// Pruebas de TARIFAS DINÁMICAS (temporada dic-2026 a mar-2027): cálculo por noche y por huéspedes, fechas especiales,
// comisión de Mercado Pago, descuento directo, ventana de venta, bloqueos, reservas existentes y panel.
import crypto from 'node:crypto';
const BASE = process.env.BASE || 'http://127.0.0.1:8787', PANEL = process.env.PANEL || 'http://127.0.0.1:8788', MP = 'http://127.0.0.1:8790';
const CLAVE = process.env.CLAVE;
let fallas = 0;
const ok = (c, m) => { console.log((c ? '  OK  ' : '  MAL ') + m); if (!c) fallas++; };
const j = r => r.json();
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
await fetch(MP + '/__control/jwks', { method: 'POST', body: JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }) });
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), ahoraS = Math.floor(Date.now() / 1000);
const h = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' }), p = b64({ iss: 'https://equipo-prueba.cloudflareaccess.com', aud: ['aud-de-prueba'], email: 'duenos@example.com', iat: ahoraS, nbf: ahoraS, exp: ahoraS + 7200 });
const TOKEN = `${h}.${p}.${crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url')}`;
const admin = (ruta, body) => fetch(PANEL + ruta, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', 'cf-access-jwt-assertion': TOKEN }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ status: r.status, ...(await j(r)) }));
const cot = (ingreso, salida, huespedes, conClave = true) => fetch(BASE + '/api/cotizar', { method: 'POST', headers: { 'content-type': 'application/json', ...(conClave ? { 'x-clave-pruebas': CLAVE } : {}) }, body: JSON.stringify({ ingreso, salida, adultos: huespedes }) }).then(async r => ({ status: r.status, ...(await j(r)) }));
const reservar = (ingreso, salida, huespedes = 4) => fetch(BASE + '/api/reservas', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), 'x-clave-pruebas': CLAVE },
  body: JSON.stringify({ ingreso, salida, adultos: huespedes, menores: 0, nombre: 'Prueba Tarifas', telefono: '2664 111222', email: 'tarifas@example.com', acepto: true, mayor_edad: true, dni: String(20000000 + crypto.randomInt(0, 29999999)), medio_pago: 'mercadopago', turnstile: 'ok' }) }).then(async r => ({ status: r.status, ...(await j(r)) }));
const det = n => fetch(`${BASE}/api/pruebas/reservas/${n}`, { headers: { 'x-clave-pruebas': CLAVE } }).then(j);

// Cálculo esperado, independiente del servidor: neto lineal entre 4 y 11 huéspedes; público = neto / (1 − 50 % × 6,6 % × 1,21), hacia arriba a $1.000.
const F = 0.5 * 0.066 * 1.21;
const neto = (min, max, g) => min + (max - min) * (Math.min(Math.max(g, 4), 11) - 4) / 7;
const pub = n => Math.ceil(n / (1 - F) / 1000 - 1e-9) * 1000;
const dia = f => new Date(f + 'T12:00:00Z').getUTCDay();
const esperado = (noches, g) => noches.reduce((a, [min, max]) => a + (max == null ? pub(min) : pub(neto(min, max, g))), 0);

console.log('\n1) Cotizaciones para 4, 8 y 11 huéspedes');
const casos = [
  ['Diciembre normal (1 y 2/12)', '2026-12-01', '2026-12-03', [[160000, 210000], [160000, 210000]]],
  ['Carnaval (6 y 7/2)', '2027-02-06', '2027-02-08', [[265000, 365000], [265000, 365000]]],
  ['Navidad (24 y 25/12, tarifa fija)', '2026-12-24', '2026-12-26', [[350000, null], [350000, null]]],
  ['Semana Santa (24 y 25/3)', '2027-03-24', '2027-03-26', [[260000, 360000], [260000, 360000]]],
  ['Combinada: 3 y 4/2 comunes + 5/2 Carnaval', '2027-02-03', '2027-02-06', [[195000, 285000], [195000, 285000], [265000, 365000]]],
  ['Diciembre con viernes y sábado (11 al 14/12)', '2026-12-11', '2026-12-14', ['2026-12-11', '2026-12-12', '2026-12-13'].map(f => [5, 6].includes(dia(f)) ? [175000, 230000] : [160000, 210000])],
  ['Pascua (28/3) + marzo fin (29/3)', '2027-03-28', '2027-03-30', [[220000, 310000], [180000, 270000]]]
];
const ejemplos = [];
for (const [nombre, a, b, noches] of casos) {
  for (const g of [4, 8, 11]) {
    const c = await cot(a, b, g);
    const esp = esperado(noches, g);
    ok(c.status === 200 && c.total === esp && c.sena === Math.round(esp / 2) && c.saldo === esp - Math.round(esp / 2), `${nombre} · ${g} huéspedes: total $${c.total?.toLocaleString('es-AR')} (esperado $${esp.toLocaleString('es-AR')})`);
    if (g === 8 || nombre.startsWith('Navidad')) ejemplos.push({ nombre, g, total: c.total, sena: c.sena, saldo: c.saldo });
  }
}
const nav4 = await cot('2026-12-24', '2026-12-26', 4), nav11 = await cot('2026-12-24', '2026-12-26', 11);
ok(nav4.total === nav11.total, 'Navidad: el mismo precio para 4 que para 11 huéspedes');
const c1 = await cot('2026-12-01', '2026-12-03', 8);
ok(!('_interno' in c1) && !JSON.stringify(c1).includes('neto') && c1.noches_detalle.length === 2, 'la respuesta pública no muestra netos ni comisiones internas; sí el detalle por noche');
ok(c1.noches_detalle.every(x => x.precio % 1000 === 0), 'precios redondeados a $1.000');

console.log('\n2) Comisión de Mercado Pago (una sola vez)');
const sim = await admin('/api/admin/tarifas/simular', { ingreso: '2026-12-01', salida: '2026-12-03', huespedes: 4 });
ok(sim.status === 200 && sim.neto_total === 320000 && sim.total === 2 * pub(160000) && sim.total - sim.comision_estimada >= sim.neto_total, `neto $320.000 → público $${sim.total.toLocaleString('es-AR')}; comisión estimada $${sim.comision_estimada.toLocaleString('es-AR')}: el neto queda cubierto`);
ok(sim.total < Math.ceil(320000 / (1 - F) / (1 - F)), 'la comisión no se suma dos veces');

console.log('\n3) Ventana de venta y estadía mínima');
let r = await cot('2027-04-01', '2027-04-03', 4); ok(r.status === 400 && r.error === 'fuera_de_temporada', 'noches de abril de 2027: rechazadas');
r = await cot('2026-11-29', '2026-12-02', 4); ok(r.status === 400 && r.error === 'fuera_de_temporada', 'ingreso antes del 1/12/2026: rechazado');
r = await cot('2027-03-30', '2027-04-01', 4); ok(r.status === 200 && r.disponible, 'salida el 1/4/2027 (última noche 31/3): permitida');
r = await cot('2026-12-02', '2026-12-03', 4); ok(r.status === 400 && r.error === 'estadia_minima', 'una sola noche: rechazada (mínimo 2)');
r = await reservar('2027-04-02', '2027-04-05'); ok(r.status === 400 && r.error === 'fuera_de_temporada', 'reserva posterior a marzo: rechazada también al reservar');
const pubT = await (await fetch(BASE + '/api/tarifas')).json();
ok(pubT.dinamicas && pubT.venta.desde === '2026-12-01' && pubT.venta.hasta === '2027-04-01' && pubT.desde[4] > 0 && pubT.desde[11] >= pubT.desde[4], 'la web recibe la ventana de venta y el precio «desde» por cantidad de huéspedes');

console.log('\n4) Bloqueos y reservas existentes');
const bq = await admin('/api/admin/bloqueos', { desde: '2026-12-24', hasta: '2026-12-26', origen: 'personal', nota: 'Navidad' });
ok(bq.status === 200, 'bloqueo manual de Navidad');
r = await cot('2026-12-24', '2026-12-26', 4); ok(r.status === 200 && r.disponible === false, 'Navidad bloqueada: el presupuesto la muestra NO disponible');
r = await reservar('2026-12-24', '2026-12-26'); ok(r.status === 409, 'y no se puede reservar');
let IN = null, OUT = null;
for (let d = 4; d <= 27 && !IN; d++) {
  const a = '2027-01-' + String(d).padStart(2, '0'), b = '2027-01-' + String(d + 2).padStart(2, '0'), m = '2027-01-' + String(d + 1).padStart(2, '0');
  if ([5, 6].includes(dia(a)) || [5, 6].includes(dia(m))) continue; // dos noches de semana
  const c = await cot(a, b, 8); if (c.status === 200 && c.disponible) { IN = a; OUT = b; }
}
const res = await reservar(IN, OUT, 8);
const antes = await det(res.numero);
console.log('  DEP', res.status, res.error, res.mensaje);
ok(res.status === 201 && antes.total === esperado([[205000, 295000], [205000, 295000]], 8), `reserva existente creada con $${antes.total?.toLocaleString('es-AR')}`);

console.log('\n5) Administrador de tarifas');
let g = await admin('/api/admin/tarifas');
ok(g.status === 200 && g.tarifas.temporadas.length >= 16 && g.activas_en_web === true, 'el panel carga las tarifas vigentes');
const t2 = JSON.parse(JSON.stringify(g.tarifas));
t2.temporadas.find(s => s.nombre === 'Enero').min = 250000;
let s = await admin('/api/admin/tarifas', { tarifas: t2, nota: 'Subo enero' });
ok(s.status === 200, 'guardar un cambio de tarifa');
const despues = await det(res.numero);
ok(antes.total > 0 && despues.total === antes.total && despues.sena === antes.sena, 'la reserva existente NO cambia de precio');
r = await cot(IN, OUT, 4); ok(r.total === 2 * pub(250000), 'las cotizaciones nuevas usan la tarifa nueva');
const mal = JSON.parse(JSON.stringify(t2)); mal.temporadas[0].min = 300000; mal.temporadas[0].max = 200000;
ok((await admin('/api/admin/tarifas', { tarifas: mal })).status === 400, 'mínimo mayor que máximo: rechazado');
const t3 = JSON.parse(JSON.stringify(t2)); t3.noches = { '2027-01-25': { fija: 400000 } };
await admin('/api/admin/tarifas', { tarifas: t3, nota: 'Noche especial' });
r = await cot('2027-01-25', '2027-01-27', 11); ok(r.noches_detalle[0].precio === pub(400000), 'una tarifa manual de noche manda sobre la temporada');
g = await admin('/api/admin/tarifas');
ok(g.historial.length >= 2 && g.historial[0].por === 'duenos@example.com' && g.historial.some(x => x.nota === 'Subo enero'), 'historial de modificaciones con autor y nota');

console.log('\n6) Precio directo frente a Booking (solo con referencia verificada)');
r = await cot('2027-01-12', '2027-01-14', 4); ok(!r.descuento_directo, 'sin referencia cargada: no se anuncia ningún descuento');
const t4 = JSON.parse(JSON.stringify(t3));
t4.temporadas.find(x => x.nombre === 'Enero').min = 205000;
t4.descuento_directo = { activo: true, pct: 15, referencias: [
  { desde: '2027-01-10', hasta: '2027-01-15', plataforma: 'Booking', precio_4: 300000, precio_11: 400000, verificada: '2026-11-28' },
  { desde: '2027-02-05', hasta: '2027-02-09', plataforma: 'Booking', precio_4: 500000, precio_11: 600000, verificada: '2026-11-28' },
  { desde: '2027-01-16', hasta: '2027-01-18', plataforma: 'Airbnb', precio_4: 200000, precio_11: 300000, verificada: '2026-11-28' }
] };
ok((await admin('/api/admin/tarifas', { tarifas: t4, nota: 'Referencia Booking' })).status === 200, 'referencia de Booking cargada y verificada');
r = await cot('2027-01-12', '2027-01-14', 4);
ok(r.total === 2 * Math.ceil(300000 * 0.85 / 1000) * 1000 && r.descuento_directo && r.descuento_directo.pct === 15, `precio directo 15 % debajo de Booking: $${r.total.toLocaleString('es-AR')} (se aplica una sola vez)`);
r = await cot('2027-02-06', '2027-02-08', 4); ok(r.total === 2 * pub(265000) && !r.descuento_directo, 'Carnaval: sin descuento promocional');
r = await cot('2027-01-16', '2027-01-18', 4); ok(r.noches_detalle.every(x => x.precio >= pub([5, 6].includes(dia(x.fecha)) ? 215000 : 205000)) && !r.descuento_directo, 'referencia baja: nunca debajo del mínimo neto + comisión y sin anunciar descuento falso');

console.log('\nEjemplos para el informe:');
for (const x of ejemplos.filter(x => x.g === 8 || x.nombre.startsWith('Navidad'))) console.log(`  EJ ${x.nombre} · ${x.g} huéspedes · total ${x.total} · seña ${x.sena} · saldo ${x.saldo}`);
console.log(fallas ? `\n${fallas} pruebas fallaron` : '\nTodas las pruebas pasaron');
process.exit(fallas ? 1 : 0);

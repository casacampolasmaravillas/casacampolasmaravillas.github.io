// Carga las credenciales de PRODUCCIÓN de Mercado Pago en el Worker público, de forma verificable y sin mostrarlas:
//   MP_ACCESS_TOKEN_PROD    → Access Token de producción (empieza con APP_USR-)
//   MP_WEBHOOK_SECRET_PROD  → clave secreta de las notificaciones Webhooks del modo PRODUCTIVO
// No toca las credenciales de prueba (MP_ACCESS_TOKEN / MP_WEBHOOK_SECRET). NO activa cobros: eso depende de
// MP_MODO = "produccion" y PAGOS_HABILITADOS = "true" en wrangler.toml, que solo se cambian con autorización.
// Cada valor se lee del PORTAPAPELES (nunca se escribe en pantalla, archivos ni historial), se controla el formato,
// se le pasa a Wrangler por la entrada estándar y se confirma comparando una huella con la que calcula el servidor.
// Uso (desde reservas/):  node scripts-locales/cargar-credenciales-mp-produccion.mjs
// La verificación final consulta un diagnóstico protegido: definí CLAVE_PRUEBAS en la terminal o revisá el resultado en Panel → Sistema → Diagnóstico.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import readline from 'node:readline/promises';

const API = 'https://reservas-casacampo.reservas-casacampo.workers.dev';
const correr = (cmd, args, entrada) => new Promise((ok, mal) => {
  const p = spawn(cmd, args, { shell: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let salida = ''; p.stdout.on('data', d => salida += d); p.stderr.on('data', d => salida += d);
  p.on('close', c => (c === 0 ? ok(salida) : mal(new Error((salida.split('\n').filter(l => /rror/.test(l)).join(' ') || 'código ' + c).slice(0, 300)))));
  p.stdin.end(entrada == null ? undefined : Buffer.from(entrada, 'utf8'));
});
const portapapeles = async () => (await correr('powershell', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'])).replace(/^﻿/, '').trim();
const vaciar = () => correr('powershell', ['-NoProfile', '-Command', 'Set-Clipboard -Value $null']).catch(() => {});
const huella = s => createHash('sha256').update(s).digest('hex').slice(0, 10);
const esperar = ms => new Promise(r => setTimeout(r, ms));
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

const PASOS = [
  { nombre: 'MP_ACCESS_TOKEN_PROD', donde: 'Mercado Pago Developers → Tus integraciones → Casa Campo Las Maravillas → Credenciales de PRODUCCIÓN → Access Token',
    validar: v => [!v && 'el portapapeles está vacío', v.startsWith('TEST-') && 'es un token de PRUEBA (TEST-), no de producción',
      v && !v.startsWith('APP_USR-') && 'no empieza con "APP_USR-"', /\s/.test(v) && 'tiene espacios o saltos de línea', v && (v.length < 40 || v.length > 120) && `largo inusual (${v.length})`].filter(Boolean) },
  { nombre: 'MP_WEBHOOK_SECRET_PROD', donde: 'Mercado Pago Developers → Tus integraciones → Casa Campo Las Maravillas → Webhooks → Configurar notificaciones → Modo PRODUCTIVO → Clave secreta',
    validar: v => [!v && 'el portapapeles está vacío', /^(APP_USR|TEST)-/.test(v) && 'parece un Access Token, no la clave secreta de Webhooks',
      /\s/.test(v) && 'tiene espacios o saltos de línea', v && (v.length < 16 || v.length > 200) && `largo inusual (${v.length})`].filter(Boolean) }
];

const huellasLocales = {};
console.log('Carga segura de credenciales de PRODUCCIÓN de Mercado Pago (no se muestran ni se guardan).\n');
for (const p of PASOS) {
  console.log(`▶ ${p.nombre}\n  Dónde: ${p.donde}`);
  const r = await rl.question('  Copiá el valor (Ctrl+C) y después presioná Enter acá. Escribí "saltar" para no cambiarlo: ');
  if (r.trim().toLowerCase() === 'saltar') { console.log('  Sin cambios.\n'); continue; }
  const v = await portapapeles();
  const prob = p.validar(v);
  if (prob.length) { console.log(`  ❌ No se cargó: ${prob.join('; ')}.\n`); await vaciar(); continue; }
  const out = await correr('npx.cmd', ['wrangler', 'secret', 'put', p.nombre], v);
  await vaciar();
  console.log(/Success/.test(out) ? `  ✓ Wrangler lo cargó (${v.length} caracteres, formato correcto). Portapapeles vaciado.\n` : '  ⚠️ Wrangler respondió sin "Success". Probá de nuevo.\n');
  huellasLocales[p.nombre] = huella(v);
}
rl.close();

console.log('Comprobando con el servidor (sin enviar ni mostrar secretos)…');
let d = null;
for (let i = 0; i < 20; i++) {
  await esperar(3000);
  d = await (await fetch(API + '/api/pruebas/mp-produccion', { cache: 'no-store', headers: process.env.CLAVE_PRUEBAS ? { 'x-clave-pruebas': process.env.CLAVE_PRUEBAS } : {} })).json().catch(() => null);
  const okT = !huellasLocales.MP_ACCESS_TOKEN_PROD || d?.token_huella === huellasLocales.MP_ACCESS_TOKEN_PROD;
  const okW = !huellasLocales.MP_WEBHOOK_SECRET_PROD || d?.webhook_secreto_huella === huellasLocales.MP_WEBHOOK_SECRET_PROD;
  if (d && okT && okW) break;
}
if (!d) { console.log('❌ No se pudo consultar el servidor.'); process.exit(1); }
console.log(`Access Token de producción: ${d.token_cargado ? 'cargado' : 'NO cargado'}${huellasLocales.MP_ACCESS_TOKEN_PROD ? (d.token_huella === huellasLocales.MP_ACCESS_TOKEN_PROD ? ' · Cloudflare recibió exactamente el valor copiado' : ' · ⚠️ la huella no coincide todavía') : ''}`);
console.log(`Cuenta según Mercado Pago: ${d.cuenta === 'produccion' ? '✅ cuenta REAL de producción' : d.cuenta === 'cuenta_de_prueba' ? '❌ es una cuenta de PRUEBA' : '❌ ' + (d.cuenta || 'sin verificar')}`);
console.log(`Clave secreta de Webhooks productivos: ${d.webhook_secreto_cargado ? 'cargada' : 'NO cargada'}${huellasLocales.MP_WEBHOOK_SECRET_PROD ? (d.webhook_secreto_huella === huellasLocales.MP_WEBHOOK_SECRET_PROD ? ' · Cloudflare recibió exactamente el valor copiado' : ' · ⚠️ la huella no coincide todavía') : ''}`);
console.log(`Cobros reales: ${d.mp_modo === 'produccion' && d.pagos_habilitados ? 'ACTIVADOS' : 'siguen APAGADOS (MP_MODO = ' + d.mp_modo + ')'}.`);
process.exit(d.cuenta === 'produccion' && d.webhook_secreto_cargado ? 0 : 1);

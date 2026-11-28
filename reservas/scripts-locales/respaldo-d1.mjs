// Copia de seguridad de la base D1 "reservas": exporta todo a un archivo .sql en %USERPROFILE%\CasaCampo-respaldos
// y muestra el marcador de Time Travel (permite volver la base a este momento exacto).
// Uso (desde reservas/):  node scripts-locales/respaldo-d1.mjs
// Restaurar a un momento:  npx.cmd wrangler d1 time-travel restore reservas --bookmark=<marcador>
import { execSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';

const dir = path.join(os.homedir(), 'CasaCampo-respaldos');
fs.mkdirSync(dir, { recursive: true });
const sello = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
const archivo = path.join(dir, `reservas-${sello}.sql`);
const info = execSync('npx.cmd wrangler d1 time-travel info reservas', { encoding: 'utf8' });
const marcador = (info.match(/bookmark is '([^']+)'/) || [])[1];
execSync(`npx.cmd wrangler d1 export reservas --remote --output "${archivo}"`, { stdio: 'ignore' });
console.log(`✅ Copia guardada: ${archivo} (${fs.statSync(archivo).size} bytes)`);
console.log(`🔖 Marcador de Time Travel: ${marcador || '(no disponible)'}`);

// Uso: node scripts/configurar.js <URL_SUPABASE> <CLAVE_ANON_PUBLICA> <URL_PAGINA_TURNOS> [CLAVE_PUBLICA_TURNSTILE]
// Solo escribe datos PÚBLICOS. Nunca pases la clave service_role.
const fs = require('fs');
const [url, anon, site, ts] = process.argv.slice(2);
if (!url || !anon || !site) { console.error('Faltan datos. Ver README.'); process.exit(1); }
if (/service_role/i.test(anon) || anon.length < 40) { console.error('Revisá la clave: tiene que ser la "anon public".'); process.exit(1); }
try { const p = JSON.parse(Buffer.from(anon.split('.')[1], 'base64').toString()); if (p.role === 'service_role') { console.error('ESA ES LA CLAVE SECRETA. Usá la "anon public".'); process.exit(1); } } catch (e) {}
const clean = (u) => u.replace(/\/+$/, '');
fs.writeFileSync('src/config.ts', `// Datos PÚBLICOS (generado por scripts/configurar.js).
export const SUPABASE_URL = '${clean(url)}';
export const SUPABASE_ANON_KEY = '${anon}';
export const SITE_URL = '${clean(site)}';
`);
fs.writeFileSync('web/config.js', `window.APP_CONFIG = {
  FUNCTION_URL: '${clean(url)}/functions/v1/public-booking',
  TURNSTILE_SITEKEY: '${ts || ''}'
};
`);
console.log('Configuración escrita en src/config.ts y web/config.js');

// Genera los dos correos (.eml) de la demo a José: uno con el adjunto «llegada.csv» y otro con «salida.csv».
// Se suben a mano en Sistema → Integraciones → «Axiscare avisos por correo» → Subir archivo (sin servidor de correo).
// Uso:  node scripts/demo/generar-correos-demo.mjs [sufijo]
// El mismo contenido no se procesa dos veces (hash): para repetir la demo, corra el script con otro sufijo (por ejemplo 2, 3…).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sufijo = process.argv[2] ?? '1';
const carpeta = join(dirname(fileURLToPath(import.meta.url)), 'correos');
mkdirSync(carpeta, { recursive: true });

const hoy = new Date();
const dia = (n) => new Date(hoy.getTime() + n * 86400000).toISOString().slice(0, 10);

// Columnas: 1 referencia, 2 SKU del cliente, 3 cantidad, 4 destino (solo salida), 5 fecha, 6 lote (solo llegada). Sin encabezado.
const llegada = [
  `LLE-DEMO-${sufijo},171-AC-201-M,100,,${dia(1)},`,
  `LLE-DEMO-${sufijo},171-AC-201-L,60,,${dia(1)},`,
  `LLE-DEMO-${sufijo},171-DU-1724,120,,${dia(1)},`,
].join('\r\n') + '\r\n';

const salida = [
  `SAL-DEMO-${sufijo},402-BIO-1067S,25,Hospicio Santa Rita - Ponce,${dia(2)}`,
  `SAL-DEMO-${sufijo},402-WOG4014412P,40,Hospicio Santa Rita - Ponce,${dia(2)}`,
].join('\r\n') + '\r\n';

function eml({ asunto, nombre, contenido }) {
  const limite = `demo-${Math.random().toString(16).slice(2)}`;
  const b64 = Buffer.from(contenido, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');
  return [
    'From: Axiscare Despacho <demo@axiscare.com>',
    'To: avisos@advancelogisticspr.com',
    `Subject: ${asunto}`,
    `Date: ${hoy.toUTCString()}`,
    `Message-ID: <demo-${nombre}-${sufijo}-${Date.now()}@axiscare.com>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${limite}"`,
    '',
    `--${limite}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    'Adjunto el documento para que Advance lo reciba. Gracias.',
    '',
    `--${limite}`,
    `Content-Type: text/csv; name="${nombre}"`,
    `Content-Disposition: attachment; filename="${nombre}"`,
    'Content-Transfer-Encoding: base64',
    '',
    b64,
    `--${limite}--`,
    '',
  ].join('\r\n');
}

writeFileSync(join(carpeta, `aviso-de-llegada-${sufijo}.eml`), eml({ asunto: `Envío de mercancía para Advance (${sufijo})`, nombre: 'llegada.csv', contenido: llegada }));
writeFileSync(join(carpeta, `aviso-de-salida-${sufijo}.eml`), eml({ asunto: `Despacho de mercancía (${sufijo})`, nombre: 'salida.csv', contenido: salida }));
console.log(`Listo en ${carpeta}: aviso-de-llegada-${sufijo}.eml y aviso-de-salida-${sufijo}.eml`);

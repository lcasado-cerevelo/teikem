// Prueba de las reglas puras del PDF de la orden en «Mis pedidos» (requerimiento 13, 2026-12-15): ruta con idioma, nombre del archivo, mensaje de cada error,
// intención de Android para el visor y reconocimiento de los bytes. Uso: npm run test:salespdf (Node 22+).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ACTION_VIEW, GRANT_READ_URI, PDF_MIME, looksLikePdf, pdfErrorKey, pdfFileName, pdfLang, pdfPath, viewIntent,
} from '../src/utils/salesPdfRules.ts';

// ---------------- idioma y ruta
assert.equal(pdfLang('es'), 'es');
assert.equal(pdfLang('en'), 'en');
assert.equal(pdfLang('en-US'), 'en');
assert.equal(pdfLang('EN'), 'en');
assert.equal(pdfLang(''), 'es', 'sin idioma: español');
assert.equal(pdfLang(null), 'es');
assert.equal(pdfLang('fr'), 'es', 'otro idioma: español');
assert.equal(pdfPath('0f8fad5b-d9cb-469f-a165-70867728950e', 'en'), 'sales-orders/0f8fad5b-d9cb-469f-a165-70867728950e/pdf?lang=en');
assert.equal(pdfPath('abc/../x', 'es'), 'sales-orders/abc%2F..%2Fx/pdf?lang=es', 'el id va codificado');

// ---------------- nombre del archivo (el mismo que da el servidor)
assert.equal(pdfFileName('OV-00012'), 'OV-00012.pdf');
assert.equal(pdfFileName(' OV/00012 '), 'OV-00012.pdf');
assert.equal(pdfFileName(''), 'orden.pdf');
assert.equal(pdfFileName(null), 'orden.pdf');

// ---------------- mensajes de error
assert.equal(pdfErrorKey({ network: true }), 'SALES_PDF.NO_SIGNAL');
assert.equal(pdfErrorKey({ network: false, status: 404 }), 'SALES_PDF.NOT_FOUND');
assert.equal(pdfErrorKey({ network: false, status: 403 }), 'SALES_PDF.FORBIDDEN');
assert.equal(pdfErrorKey({ network: false, status: 500 }), 'SALES_PDF.ERROR');
assert.equal(pdfErrorKey({ noShare: true }), 'SALES_PDF.NO_SHARE');
assert.equal(pdfErrorKey(null), 'SALES_PDF.ERROR');

// ---------------- visor de Android: ACTION_VIEW con permiso de lectura del content://
assert.equal(ACTION_VIEW, 'android.intent.action.VIEW');
assert.deepEqual(viewIntent('content://app/cache/OV-1.pdf'), { data: 'content://app/cache/OV-1.pdf', type: PDF_MIME, flags: GRANT_READ_URI });
assert.equal(GRANT_READ_URI, 1);

// ---------------- los bytes: solo un PDF se guarda
assert.equal(looksLikePdf(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])), true);
assert.equal(looksLikePdf(new TextEncoder().encode('{"title":"x"}')), false);
assert.equal(looksLikePdf(new Uint8Array([])), false);
assert.equal(looksLikePdf(null), false);

// ---------------- todas las claves que usa la pantalla existen en es y en
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lang = (f) => JSON.parse(fs.readFileSync(path.join(root, 'src/lang', f), 'utf8')).translation.SALES_PDF;
const keys = ['VIEW', 'SHARE', 'LOADING', 'SHARE_TITLE', 'NEEDS_SIGNAL', 'NO_SIGNAL', 'NOT_FOUND', 'FORBIDDEN', 'NO_SHARE', 'ERROR', 'HELP'];
for (const f of ['es.json', 'en.json']) for (const k of keys) assert.ok(lang(f)?.[k], `${f}: falta SALES_PDF.${k}`);
assert.equal(lang('es.json').VIEW, 'Ver PDF');
assert.equal(lang('en.json').SHARE, 'Share PDF');

console.log('PDF de la orden: ruta e idioma, nombre, errores, visor y bytes OK');

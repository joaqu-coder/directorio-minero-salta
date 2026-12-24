// Chequeo de frontend con Playwright (Chromium ya instalado en el entorno).
// Uso: node tests/frontend_check.mjs [carpeta_a_servir] [carpeta_pdf]
// Sirve la carpeta (por defecto la raíz del repo), prueba 360/390 px sin
// scroll horizontal, abre una ficha, inyecta una empresa hostil en el JSON
// y verifica que no ejecute código ni genere links javascript:, y exporta
// la lista a PDF A4. Sale con código 1 ante cualquier fallo.
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// require (CJS) respeta NODE_PATH; el import ESM no. Playwright viene instalado global.
const { chromium } = createRequire(import.meta.url)('playwright');

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SERVIR = resolve(process.argv[2] || RAIZ);
const CARPETA_PDF = resolve(process.argv[3] || join(RAIZ, 'tests', 'out'));
const PORT = 8799;
const BASE = `http://127.0.0.1:${PORT}/`;
mkdirSync(CARPETA_PDF, { recursive: true });

const fallos = [];
const check = (cond, msg) => { if (!cond) fallos.push(msg); console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`); };

const servidor = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: SERVIR, stdio: 'ignore' });
const esperar = async () => {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(BASE + 'data/empresas.json'); if (r.ok) return; } catch {}
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error('servidor no levantó');
};

const browser = await chromium.launch();
try {
  await esperar();

  // --- 1. Layout en 360 y 390 px ---
  for (const width of [360, 390]) {
    const ctx = await browser.newContext({ viewport: { width, height: 740 }, isMobile: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errores = [];
    page.on('pageerror', e => errores.push(e.message));
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.card');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(overflow <= 0, `${width}px: sin scroll horizontal en lista (exceso ${overflow}px)`);

    await page.locator('.card').first().click();
    await page.waitForSelector('#modalFicha[open]');
    const overflowFicha = await page.evaluate(() => {
      const d = document.querySelector('#modalFicha');
      return Math.max(d.scrollWidth - d.clientWidth, document.documentElement.scrollWidth - window.innerWidth);
    });
    check(overflowFicha <= 0, `${width}px: sin scroll horizontal en ficha (exceso ${overflowFicha}px)`);
    check(errores.length === 0, `${width}px: sin errores de JS (${errores.join(' | ') || 'ninguno'})`);
    await ctx.close();
  }

  // --- 1b. Vista, filtros, teléfonos y logos ---
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 780 }, isMobile: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.card');
    const total = await page.locator('.card').count();
    check(await page.getAttribute('#lista', 'data-vista') === 'lista', 'arranca en vista lista');

    const casos = await page.evaluate(() => ['(0387) 2430388 / 155 067 733', '(0387) 4318200 – 155 683 490',
      '(0387) 4236700 o (0388) 4311400', '(0387) 4311977 Int. 126', 'Tel.: +54 11 6841 5795',
      'Fijo: (0387) 4350661 / Móvil: 155 952 867', '', null].map(t => telefonos(t).map(x => x.marcar).join('|')));
    const esperado = ['03872430388|0387155067733', '03874318200|0387155683490', '03874236700|03884311400',
      '03874311977', '+541168415795', '03874350661|0387155952867', '', ''];
    check(JSON.stringify(casos) === JSON.stringify(esperado), `cada teléfono se marca por separado (${casos.join(', ')})`);
    const largos = await page.$$eval('.card-tel', as => as.map(a => a.getAttribute('href')).filter(h => h.replace(/\D/g, '').length > 15));
    check(largos.length === 0, `ningún enlace tel: junta dos números (${largos.join(', ') || 'ninguno'})`);

    await page.click('.chip[data-camara="CMS"]');
    const cms = await page.locator('.card').count();
    check(cms > 0 && cms < total && await page.textContent('#contador') === `${cms} empresas`, `filtro por cámara (CMS: ${cms} de ${total})`);
    await page.click('.chip[data-camara=""]');
    const rubro = await page.$eval('#rubro', s => ({ v: s.options[1].value, n: +s.options[1].text.match(/\((\d+)\)$/)[1] }));
    await page.selectOption('#rubro', rubro.v);
    check(await page.locator('.card').count() === rubro.n, `filtro por rubro (${rubro.v}: ${rubro.n})`);
    await page.fill('#buscador', 'zzzznada');
    await page.waitForSelector('#vacio:not([hidden])');
    await page.click('#quitarFiltros');
    check(await page.locator('.card').count() === total, 'quitar filtros vuelve a mostrar todas');

    await page.click('#indice button[data-letra="M"]');
    const dif = await page.evaluate(() => Math.abs(document.querySelector('.grupo[data-letra="M"]').getBoundingClientRect().top
      - document.querySelector('header').getBoundingClientRect().bottom));
    check(dif < 3, `el índice lleva a la letra M (diferencia ${dif}px)`);

    await page.click('.vistas [data-vista="mosaico"]');
    await page.reload(); await page.waitForSelector('.card');
    check(await page.getAttribute('#lista', 'data-vista') === 'mosaico', 'recuerda la vista mosaico');
    await page.waitForFunction(() => document.querySelector('.logo-box img') && !document.querySelector('.logo-box img').classList.contains('midiendo'));
    const mos = await page.evaluate(() => {
      const ve = (c, sel) => { const x = c.querySelector(sel); return !!x && x.getBoundingClientRect().width > 2; };
      const cs = [...document.querySelectorAll('.card')];
      const sin = cs.filter(c => c.querySelector('.logo-ini'));
      return { textos: cs.filter(c => ve(c, '.card-texto')).length, sin: sin.length,
        conNombre: sin.filter(c => ve(c, '.logo-nombre') && !ve(c, '.logo-ini')).length };
    });
    check(mos.textos === 0, `mosaico sin nombres bajo los logos (visibles: ${mos.textos})`);
    check(mos.sin > 0 && mos.conNombre === mos.sin, `mosaico: empresas sin logo muestran el nombre (${mos.conNombre} de ${mos.sin})`);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    check(over <= 0, `mosaico sin scroll horizontal (exceso ${over}px)`);
    await ctx.close();
  }

  // --- 1c. Celular acostado y pantalla angosta ---
  {
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#indice button');
    const encimadas = await page.$$eval('#indice button', bs => bs.filter((b, i) => i && b.getBoundingClientRect().top < bs[i - 1].getBoundingClientRect().bottom - 1
      || b.getBoundingClientRect().height < 18).length);
    check(encimadas === 0, `apaisado: letras del índice sin encimarse (${encimadas})`);
    await page.setViewportSize({ width: 320, height: 700 });
    const m = await page.evaluate(() => ({ rubro: document.querySelector('#rubro').getBoundingClientRect().width,
      chips: document.querySelector('#chipsCamaras').scrollWidth - document.querySelector('#chipsCamaras').clientWidth }));
    check(m.rubro > 200, `320px: el rubro se lee entero (${m.rubro}px)`);
    check(m.chips <= 0, `320px: cámaras completas (exceso ${m.chips}px)`);
    await ctx.close();
  }

  // --- 2. Escape y esquemas de URL con datos hostiles ---
  const original = JSON.parse(readFileSync(join(SERVIR, 'data', 'empresas.json'), 'utf-8'));
  const base = original.empresas[0];
  const hostil = {
    ...base,
    id: 999999,
    slug: 'prueba-hostil',
    nombre: 'Evil <img src=x onerror="window.__xss=1">Hostil',
    actividad: 'x',
    direccion: '<b>dir</b>',
    telefono: '',
    email: '',
    web: 'javascript:window.__xss=2',
    instagram: 'javascript:window.__xss=3',
    facebook: '',
    linkedin: '',
    logo: 'x" onerror="window.__xss=4',
    membresias: [{ camara: 'CMS', rubro: 'Minería', url_ficha: '' }],
  };
  const inyectado = { ...original, empresas: [hostil, ...original.empresas] };

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.route('**/data/empresas.json', route => route.fulfill({
    status: 200, contentType: 'application/json', body: JSON.stringify(inyectado),
  }));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.card');
  await page.waitForTimeout(300);

  const ejecuto = await page.evaluate(() => window.__xss);
  check(ejecuto === undefined, `payload en nombre/logo no se ejecuta en lista (__xss=${ejecuto})`);

  await page.locator('.card', { hasText: 'Hostil' }).first().click();
  await page.waitForSelector('#modalFicha[open]');
  await page.waitForTimeout(200);
  const ejecuto2 = await page.evaluate(() => window.__xss);
  check(ejecuto2 === undefined, `payload en ficha no se ejecuta (__xss=${ejecuto2})`);

  const jsHrefs = await page.evaluate(() =>
    [...document.querySelectorAll('#fichaContenido a[href]')].map(a => a.getAttribute('href'))
      .filter(h => /^javascript:/i.test(h)));
  check(jsHrefs.length === 0, `ningún link javascript: en la ficha (encontrados: ${jsHrefs.length})`);
  check(errores.length === 0, `sin errores de JS con datos hostiles (${errores.join(' | ') || 'ninguno'})`);
  await ctx.close();

  // --- 3. Impresión A4 de la lista ---
  const ctxPrint = await browser.newContext({ viewport: { width: 1000, height: 1200 }, serviceWorkers: 'block' });
  const pagePrint = await ctxPrint.newPage();
  await pagePrint.goto(BASE, { waitUntil: 'domcontentloaded' });
  await pagePrint.waitForSelector('.card');
  await pagePrint.emulateMedia({ media: 'print' });
  const pdf = join(CARPETA_PDF, 'lista-A4.pdf');
  await pagePrint.pdf({ path: pdf, format: 'A4', printBackground: true });
  check(readFileSync(pdf).length > 1000, `PDF A4 generado: ${pdf}`);
  await ctxPrint.close();
} catch (e) {
  fallos.push(String(e));
  console.log('FAIL excepción:', e);
} finally {
  await browser.close();
  servidor.kill();
}

console.log(fallos.length ? `\n${fallos.length} chequeo(s) fallaron` : '\nTodos los chequeos pasaron');
process.exit(fallos.length ? 1 : 0);

import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)=(.*)$/); return m ? [m[1], m[2]] : [a.replace(/^--/, ''), true];
}));
const id = args.id || 'video_001';
const baseUrl = String(args.baseUrl || process.env.VIDEO_BASE_URL || 'http://localhost:8083').replace(/\/$/, '');
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/catalog.json'), 'utf8'));
const item = catalog.items.find((x) => x.id === id);
if (!item) throw new Error(`No existe ${id} en catalog.json`);

const credsPath = process.env.VIDEO_CREDS || path.join(ROOT, 'capture-credentials.json');
const creds = fs.existsSync(credsPath) ? JSON.parse(fs.readFileSync(credsPath, 'utf8')) : {};
const email = args.email || process.env.QA_EMAIL || creds.email;
const password = args.password || process.env.QA_PASSWORD || creds.password;
if (!email || !password) throw new Error('Faltan credenciales QA. Setear QA_EMAIL/QA_PASSWORD o video-studio/capture-credentials.json');

const TMP = path.join(ROOT, 'tmp', id);
const VIDEO_DIR = path.join(TMP, 'record');
fs.mkdirSync(VIDEO_DIR, { recursive: true });

const W = 1080; const H = 1920;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensureLogin(page) {
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForTimeout(4000);
  const body = () => page.locator('body').innerText().catch(() => '');
  let txt = (await body()).toLowerCase();
  if (txt.includes('agenda') || txt.includes('clientas') || (txt.includes('turnos') && !txt.includes('acceso'))) return;
  const ingresar = page.getByText('Ingresar', { exact: true }).first();
  if (await ingresar.isVisible().catch(() => false)) await ingresar.click().catch(() => {});
  await page.waitForTimeout(500);
  const inputs = page.locator('input, textarea');
  const count = await inputs.count();
  if (count >= 2) {
    await inputs.nth(0).fill(email);
    await inputs.nth(1).fill(password);
  } else if (count === 1) {
    await inputs.nth(0).fill(email);
  }
  const submit = page.getByRole('button', { name: /Ingresar/i }).last();
  if (await submit.isVisible().catch(() => false)) await submit.click().catch(() => {});
  await page.waitForTimeout(5000);
  txt = (await body()).toLowerCase();
  if (txt.includes('contraseña') && (txt.includes('incorrect') || txt.includes('invalid'))) {
    throw new Error('Login QA falló: credenciales inválidas');
  }
}

async function gotoTab(page, name) {
  const map = { agenda: 'Agenda', clientas: 'Clientas', insumos: 'Insumos', balance: 'Balance', turnos: 'Turnos' };
  if (name === 'settings') {
    const btn = page.getByRole('button', { name: /Ajustes|Configuración/i }).first();
    if (await btn.isVisible().catch(() => false)) await btn.click().catch(() => {});
    await sleep(1200);
    return;
  }
  const label = map[name] || name;
  const tab = page.getByRole('tab', { name: label }).first();
  if (await tab.isVisible().catch(() => false)) await tab.click({ timeout: 3000 }).catch(() => {});
  else await page.getByText(label, { exact: true }).first().click({ timeout: 3000 }).catch(() => {});
  await sleep(1200);
}

async function safeTap(page, x, y) {
  const vp = page.viewportSize();
  const sx = Math.round((x / W) * vp.width);
  const sy = Math.round((y / H) * vp.height);
  await page.mouse.move(sx, sy, { steps: 18 });
  await sleep(120);
  await page.mouse.click(sx, sy, { delay: 90 }).catch(() => {});
}

async function safeType(page, target, text) {
  const selectors = [target, 'input:focus', 'textarea:focus', 'input:visible', 'textarea:visible', '[contenteditable="true"]:visible'].filter(Boolean);
  for (const sel of selectors) {
    const loc = page.locator(sel).first();
    if (await loc.isVisible().catch(() => false)) {
      await loc.click({ force: true }).catch(() => {});
      await loc.fill('').catch(() => {});
      await loc.type(String(text), { delay: 35 }).catch(async () => { await loc.fill(String(text)).catch(() => {}); });
      return;
    }
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 405, height: 720 },
    deviceScaleFactor: 3,
    locale: 'es-AR',
    colorScheme: 'dark',
    recordVideo: { dir: VIDEO_DIR, size: { width: 810, height: 1440 } },
  });
  const page = await context.newPage();
  try {
    await ensureLogin(page);
    await gotoTab(page, item.screen || 'agenda');
    await sleep(1200);
    for (const action of item.actions || []) {
      if (action.type === 'wait') { await sleep(Number(action.ms || 400)); }
      else if (action.type === 'screen') { await gotoTab(page, action.name); await sleep(500); }
      else if (action.type === 'tap') { await safeTap(page, Number(action.x || 540), Number(action.y || 960)); await sleep(450); }
      else if (action.type === 'type') { await safeType(page, action.target, action.text || ''); await sleep(500); }
      else if (action.type === 'scroll') {
        const vp = page.viewportSize();
        await page.mouse.move(vp.width / 2, vp.height / 2, { steps: 10 });
        await page.mouse.wheel(0, Number(action.dy || 300));
        await sleep(700);
      }
      else if (action.type === 'move') {
        const vp = page.viewportSize();
        await page.mouse.move(Math.round((action.x / W) * vp.width), Math.round((action.y / H) * vp.height), { steps: 20 });
        await sleep(250);
      }
    }
    await sleep(1200);
    const video = page.video();
    await page.close();
    const srcPath = video ? await video.path() : null;
    const dest = path.join(TMP, 'capture.webm');
    if (srcPath && fs.existsSync(srcPath)) {
      fs.copyFileSync(srcPath, dest);
      try { fs.unlinkSync(srcPath); } catch {}
    } else {
      throw new Error('Playwright no generó video de captura');
    }
    const props = { id, title: item.title, hook: item.hook, cta: item.cta, captions: item.captions, width: W, height: H, source: 'capture.webm' };
    fs.writeFileSync(path.join(TMP, 'props.json'), JSON.stringify(props, null, 2));
    console.log(JSON.stringify({ ok: true, id, capture: dest }));
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });

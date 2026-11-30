import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST, screenshotOutDir } from './app-source.mjs';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

const boot = fs.readFileSync(path.join(DIST, 'theme-boot.js'), 'utf8');
assert(boot.includes("osr_theme_v1") && boot.includes('toggle') && !/return 'system'/.test(boot) && !boot.includes("follows device"), 'theme-boot.js stores a two-state light/dark mode (no system default)');
assert(!/prefers-color-scheme/.test(boot), 'theme-boot.js does not follow prefers-color-scheme');
assert(boot.includes("data-theme") && /persist/.test(boot) && boot.includes('migrateStored') && boot.includes("'system'") && boot.includes("'auto'"), 'theme is applied before page script and legacy system/auto values migrate to light');

for (const rel of ['index.html', 'admin.html', 'migrate-log.html', 'offline.html', '404.html']) {
  const html = fs.readFileSync(path.join(DIST, rel), 'utf8');
  const bootAt = html.indexOf('src="/theme-boot.js"');
  const cssAt = html.search(/href="[^"]*app\.[A-Za-z0-9_-]+\.css/) >= 0 ? html.search(/href="[^"]*app\.[A-Za-z0-9_-]+\.css/) : html.indexOf('app.css');
  assert(bootAt >= 0 && cssAt >= 0 && bootAt < cssAt, rel + ' loads theme-boot.js before hashed app.css');
}

for (const rel of ['index.html', 'admin.html']) {
  const html = fs.readFileSync(path.join(DIST, rel), 'utf8');
  assert(html.includes('id="btn-theme-toggle"') && html.includes('data-theme-icon="light"') && html.includes('data-theme-icon="dark"') && !html.includes('data-theme-icon="system"'), rel + ' has a compact Light/Dark sun/moon toggle');
  assert(html.includes('aria-pressed="false"') && /aria-label="Theme: Light/.test(html), rel + ' ships with light-mode label and aria-pressed');
}

const sw = fs.readFileSync(path.join(DIST, 'sw.js'), 'utf8');
assert(sw.includes("CACHE_VERSION = 'osr-pwa-v7'") && sw.includes("'/theme-boot.js'"), 'sw.js v7 precaches theme-boot.js');

const themeSrc = fs.readFileSync(path.join(ROOT, 'test/test_theme.mjs'), 'utf8');
const appSourceSrc = fs.readFileSync(path.join(ROOT, 'test/app-source.mjs'), 'utf8');
assert(!/path:\s*['\"]\/workspace/.test(themeSrc) && !/['\"]\/workspace\//.test(themeSrc), 'theme test does not write to a hardcoded /workspace path');
assert(!/return\s+['\"]\/workspace['\"]/.test(appSourceSrc), 'screenshotOutDir does not hardcode /workspace');
assert(screenshotOutDir() === path.join(ROOT, 'screenshots'), 'screenshotOutDir defaults to the gitignored screenshots folder');

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
  const file = path.join(DIST, urlPath === '/' ? '/index.html' : urlPath);
  if (!file.startsWith(DIST)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const origin = `http://127.0.0.1:${PORT}`;
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });

async function openPage(url, beforeGoto) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  if (beforeGoto) await beforeGoto(page);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
  return { page, errs };
}

const { page, errs } = await openPage(`${origin}/index.html?test=1`);
await page.waitForFunction(() => window.OSRTheme, { timeout: 20000 });

const firstVisit = await page.evaluate(() => {
  const btn = document.getElementById('btn-theme-toggle');
  const visibleIcon = [...btn.querySelectorAll('[data-theme-icon]')].filter(el => !el.classList.contains('hidden')).map(el => el.getAttribute('data-theme-icon'));
  return {
    mode: window.OSRTheme.getMode(),
    theme: document.documentElement.getAttribute('data-theme'),
    stored: localStorage.getItem('osr_theme_v1'),
    title: btn.getAttribute('title') || '',
    label: btn.getAttribute('aria-label') || '',
    pressed: btn.getAttribute('aria-pressed'),
    visibleIcon,
    hasSystemIcon: !!btn.querySelector('[data-theme-icon="system"]')
  };
});
assert(firstVisit.mode === 'light' && firstVisit.theme === 'light', 'first visit defaults to light mode');
assert(firstVisit.stored === null || firstVisit.stored === 'light', 'first visit does not persist a system/auto value: ' + firstVisit.stored);
assert(firstVisit.visibleIcon.length === 1 && firstVisit.visibleIcon[0] === 'light' && !firstVisit.hasSystemIcon, 'the visible icon is the sun (current light mode)');
assert(firstVisit.title === 'Theme: Light' && /switch to dark/i.test(firstVisit.label) && firstVisit.pressed === 'false', 'toggle has a light-mode tooltip, aria-label, and aria-pressed=false');

const flipped = await page.evaluate(() => {
  const seen = [window.OSRTheme.getMode()];
  seen.push(window.OSRTheme.toggle());
  const btn = document.getElementById('btn-theme-toggle');
  const afterDark = {
    stored: localStorage.getItem('osr_theme_v1'),
    theme: document.documentElement.getAttribute('data-theme'),
    icon: [...btn.querySelectorAll('[data-theme-icon]')].filter(el => !el.classList.contains('hidden')).map(el => el.getAttribute('data-theme-icon'))[0],
    pressed: btn.getAttribute('aria-pressed')
  };
  seen.push(window.OSRTheme.toggle());
  return { seen, afterDark, storedAfter: localStorage.getItem('osr_theme_v1') };
});
assert(JSON.stringify(flipped.seen) === JSON.stringify(['light', 'dark', 'light']), 'clicking the toggle flips Light ↔ Dark: ' + JSON.stringify(flipped.seen));
assert(flipped.afterDark.stored === 'dark' && flipped.afterDark.theme === 'dark' && flipped.afterDark.icon === 'dark' && flipped.afterDark.pressed === 'true', 'dark mode persists, shows the crescent moon, and sets aria-pressed');
assert(flipped.storedAfter === 'light', 'toggling back to light persists');

const { page: darkPrefPage, errs: darkPrefErrs } = await openPage(`${origin}/index.html?test=1`, async (p) => {
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
  await p.evaluateOnNewDocument(() => { try { localStorage.removeItem('osr_theme_v1'); } catch (e) {} });
});
await darkPrefPage.waitForFunction(() => window.OSRTheme, { timeout: 20000 });
const ignoredScheme = await darkPrefPage.evaluate(() => ({
  mode: window.OSRTheme.getMode(),
  theme: document.documentElement.getAttribute('data-theme')
}));
assert(ignoredScheme.mode === 'light' && ignoredScheme.theme === 'light', 'first visit stays light even when prefers-color-scheme is dark: ' + JSON.stringify(ignoredScheme));
errs.push(...darkPrefErrs);
await darkPrefPage.close();

async function loadWithStored(value) {
  const { page: p, errs: e } = await openPage(`${origin}/index.html?test=1`, async (pg) => {
    await pg.evaluateOnNewDocument((v) => { try { localStorage.setItem('osr_theme_v1', v); } catch (err) {} }, value);
  });
  await p.waitForFunction(() => window.OSRTheme, { timeout: 20000 });
  const result = await p.evaluate(() => ({
    mode: window.OSRTheme.getMode(),
    theme: document.documentElement.getAttribute('data-theme'),
    stored: localStorage.getItem('osr_theme_v1')
  }));
  await p.close();
  errs.push(...e);
  return result;
}
const migratedSystem = await loadWithStored('system');
assert(migratedSystem.mode === 'light' && migratedSystem.stored === 'light', 'legacy system value migrates to light: ' + JSON.stringify(migratedSystem));
const migratedAuto = await loadWithStored('auto');
assert(migratedAuto.mode === 'light' && migratedAuto.stored === 'light', 'legacy auto value migrates to light: ' + JSON.stringify(migratedAuto));
const keptDark = await loadWithStored('dark');
assert(keptDark.mode === 'dark' && keptDark.stored === 'dark', 'a saved dark choice is honoured: ' + JSON.stringify(keptDark));


async function readTheme(target) {
  return target.evaluate(() => {
    const btn = document.getElementById('btn-theme-toggle');
    const icon = [...btn.querySelectorAll('[data-theme-icon]')].find(el => !el.classList.contains('hidden'))?.getAttribute('data-theme-icon');
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      stored: localStorage.getItem('osr_theme_v1'),
      mode: window.OSRTheme.getMode(),
      pressed: btn.getAttribute('aria-pressed'),
      icon,
      oneListener: document.documentElement.getAttribute('data-theme-listener') === '1'
    };
  });
}

async function openClickPage(url, stored) {
  const { page: p, errs: e } = await openPage(url, async (pg) => {
    await pg.evaluateOnNewDocument((v) => {
      try {
        if (v == null) localStorage.removeItem('osr_theme_v1');
        else localStorage.setItem('osr_theme_v1', v);
      } catch (err) {}
    }, stored);
  });
  await p.waitForFunction(() => window.OSRTheme && document.getElementById('btn-theme-toggle'), { timeout: 20000 });
  errs.push(...e);
  return p;
}

async function assertClickCycle(url, label) {
  const p = await openClickPage(url, 'dark');
  let s = await readTheme(p);
  assert(s.theme === 'dark' && s.stored === 'dark' && s.oneListener, label + ' starts in saved dark with a single listener: ' + JSON.stringify(s));
  await p.click('#btn-theme-toggle');
  s = await readTheme(p);
  assert(s.theme === 'light' && s.stored === 'light' && s.icon === 'light' && s.pressed === 'false', 'one click from saved dark takes ' + label + ' to light: ' + JSON.stringify(s));
  await p.click('#btn-theme-toggle');
  s = await readTheme(p);
  assert(s.theme === 'dark' && s.stored === 'dark' && s.icon === 'dark' && s.pressed === 'true', 'a second click takes ' + label + ' back to dark: ' + JSON.stringify(s));
  await p.close();
}

await assertClickCycle(`${origin}/index.html?test=1`, 'the tree page');
await assertClickCycle(`${origin}/admin.html?test=1`, 'the admin page');

const legacyPage = await openClickPage(`${origin}/index.html?test=1`, 'system');
let legacy = await readTheme(legacyPage);
assert(legacy.theme === 'light' && legacy.stored === 'light', 'legacy system starts migrated to light: ' + JSON.stringify(legacy));
await legacyPage.click('#btn-theme-toggle');
legacy = await readTheme(legacyPage);
assert(legacy.theme === 'dark' && legacy.stored === 'dark', 'one click from a migrated legacy value goes to dark: ' + JSON.stringify(legacy));
await legacyPage.click('#btn-theme-toggle');
legacy = await readTheme(legacyPage);
assert(legacy.theme === 'light' && legacy.stored === 'light', 'a second click from that dark state returns to light: ' + JSON.stringify(legacy));
await legacyPage.close();

const desyncPage = await openClickPage(`${origin}/index.html?test=1`, 'dark');
await desyncPage.evaluate(() => { try { localStorage.setItem('osr_theme_v1', 'system'); } catch (err) {} });
let desync = await readTheme(desyncPage);
assert(desync.theme === 'dark' && desync.stored === 'system', 'desync fixture: applied dark, leftover system in storage: ' + JSON.stringify(desync));
await desyncPage.click('#btn-theme-toggle');
desync = await readTheme(desyncPage);
assert(desync.theme === 'light' && desync.stored === 'light' && desync.icon === 'light' && desync.pressed === 'false', 'one click flips applied dark to light even when storage still held a legacy value: ' + JSON.stringify(desync));
await desyncPage.close();

const desyncAdmin = await openClickPage(`${origin}/admin.html?test=1`, 'dark');
await desyncAdmin.evaluate(() => { try { localStorage.setItem('osr_theme_v1', 'light'); } catch (err) {} });
let da = await readTheme(desyncAdmin);
assert(da.theme === 'dark' && da.stored === 'light', 'admin desync fixture: applied dark, storage light: ' + JSON.stringify(da));
await desyncAdmin.click('#btn-theme-toggle');
da = await readTheme(desyncAdmin);
assert(da.theme === 'light' && da.stored === 'light' && da.icon === 'light', 'one click flips applied admin dark to light despite stale storage: ' + JSON.stringify(da));
await desyncAdmin.close();


const adminPage = (await openPage(`${origin}/admin.html?test=1`)).page;
adminPage.on('pageerror', e => errs.push('admin ' + String(e)));
await adminPage.waitForFunction(() => window.OSRTheme, { timeout: 20000 });
const admin = await adminPage.evaluate(() => {
  window.OSRTheme.apply('dark');
  const btn = document.getElementById('btn-theme-toggle');
  return {
    theme: document.documentElement.getAttribute('data-theme'),
    icon: [...btn.querySelectorAll('[data-theme-icon]')].find(el => !el.classList.contains('hidden'))?.getAttribute('data-theme-icon'),
    pressed: btn.getAttribute('aria-pressed')
  };
});
assert(admin.theme === 'dark' && admin.icon === 'dark' && admin.pressed === 'true', 'admin toggle shows the moon in dark mode');
await adminPage.evaluate(() => window.OSRTheme.apply('light'));
const lightBack = await adminPage.evaluate(() => ({
  theme: document.documentElement.getAttribute('data-theme'),
  pressed: document.getElementById('btn-theme-toggle').getAttribute('aria-pressed'),
  icon: [...document.querySelectorAll('#btn-theme-toggle [data-theme-icon]')].find(el => !el.classList.contains('hidden'))?.getAttribute('data-theme-icon')
}));
assert(lightBack.theme === 'light' && lightBack.pressed === 'false' && lightBack.icon === 'light', 'switching admin back to light updates data-theme and the sun icon');
await adminPage.close();

assert(errs.length === 0, 'no page errors: ' + errs.slice(0, 2).join(' | '));
await browser.close();
server.close();
if (failed.length) { console.error('\n' + failed.length + ' failed'); process.exit(1); }
console.log('\nAll theme tests passed');

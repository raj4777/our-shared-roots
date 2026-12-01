// The zoom toolbar "Me" button and the H shortcut jump to the central person.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST } from './app-source.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png'
};
const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

const indexSrcPath = fs.existsSync(path.join(ROOT, 'src/index.html'))
  ? path.join(ROOT, 'src/index.html')
  : path.join(ROOT, 'index.html');
const treeSrc = fs.readFileSync(path.join(ROOT, 'src/tree.js'), 'utf8');
const indexSrc = fs.readFileSync(indexSrcPath, 'utf8');

assert(indexSrc.includes('id="btn-go-to-me"'), 'index.html has the Me button next to Fit');
assert(/id="btn-fit-screen"[\s\S]{0,400}id="btn-go-to-me"/.test(indexSrc), 'Me button is immediately after the Fit button');
assert(indexSrc.includes('title="Go to me (H)"'), 'Me button title mentions the H shortcut');
assert(indexSrc.includes('aria-keyshortcuts="h"'), 'Me button declares aria-keyshortcuts="h"');
assert(indexSrc.includes('role="tooltip"') && indexSrc.includes('Go to me (H)'), 'Me button has a styled tooltip that mentions H');
assert(treeSrc.includes('function goToCentralPerson()'), 'tree.js factors the jump into goToCentralPerson');
assert(treeSrc.includes('resolveCentralPersonIdForUser() || appState.centralPersonId'), 'goToCentralPerson uses the same central-person resolution');
assert(treeSrc.includes("document.getElementById('btn-center-on-main')?.addEventListener('click', () => {\n        goToCentralPerson();"), 'Center View reuses goToCentralPerson');
assert(treeSrc.includes("document.getElementById('btn-go-to-me')?.addEventListener('click', goToCentralPerson);"), 'Me button click calls goToCentralPerson');
assert(treeSrc.includes("if (e.key !== 'h' && e.key !== 'H') return;"), 'H and h both trigger the shortcut');
assert(treeSrc.includes('e.ctrlKey || e.metaKey || e.altKey'), 'shortcut ignores Ctrl, Meta, and Alt');
assert(treeSrc.includes('isTypingOrEditableTarget') && treeSrc.includes('isModalOrDialogOpen'), 'shortcut ignores typing targets and open dialogs');

const person = (id, given, surname, sex) => ({ id, given, surname, sex, livingStatus: 'living', events: [] });
const persons = {
  ravi: person('ravi', 'Ravi', 'Patil', 'M'),
  mira: person('mira', 'Mira', 'Brook', 'F'),
  dev: person('dev', 'Dev', 'Patil', 'M'),
  lila: person('lila', 'Lila', 'Brook', 'F')
};
const child = (id) => ({ personId: id, linkage: 'biological' });
const demoState = {
  tree: { title: 'Demo family', id: 'd', revision: 1 },
  persons,
  families: {
    f1: { id: 'f1', partner1Id: 'ravi', partner2Id: 'mira', status: 'married', children: [child('dev'), child('lila')] }
  },
  accessControl: { permissions: [] },
  changeEvents: [],
  changeSequence: 0,
  superAdminEmail: 'sa@example.com',
  centralPersonId: 'ravi'
};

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
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
});

function cardOffset(page, id) {
  return page.evaluate((personId) => {
    const card = document.querySelector('[data-person-card="' + personId + '"]');
    const vp = document.getElementById('canvas-viewport');
    if (!card || !vp) return null;
    const cr = card.getBoundingClientRect();
    const vr = vp.getBoundingClientRect();
    return {
      dx: (cr.left + cr.width / 2) - (vr.left + vr.width / 2),
      dy: (cr.top + cr.height / 2) - (vr.top + vr.height / 2)
    };
  }, id);
}

try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__TREE, { timeout: 15000 });
  await page.evaluate((state) => {
    const T = window.__TREE;
    T.load(state);
    T.setTestWrite?.(() => ({ ok: true }));
    const ui = T.getUi();
    ui.focusMode = false;
    T.invalidateTreeLayoutCache?.();
    T.renderAll();
    T.fitTreeToScreen();
    document.getElementById('toast-banner')?.classList.add('hidden');
  }, demoState);
  await new Promise((r) => setTimeout(r, 400));

  const markup = await page.evaluate(() => {
    const btn = document.getElementById('btn-go-to-me');
    const bar = document.getElementById('canvas-bottom-controls');
    const fit = document.getElementById('btn-fit-screen');
    return {
      present: !!btn,
      visible: !!(btn && btn.offsetParent),
      barVisible: !!(bar && !bar.classList.contains('hidden')),
      text: (btn?.innerText || '').trim(),
      title: btn?.getAttribute('title') || '',
      shortcuts: btn?.getAttribute('aria-keyshortcuts') || '',
      afterFit: !!(fit && btn && fit.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING),
      tooltip: btn?.querySelector('[role="tooltip"]')?.textContent?.trim() || ''
    };
  });
  assert(markup.present && markup.visible && markup.barVisible, 'Me button is visible in the bottom toolbar');
  assert(markup.text === 'Me' || markup.text.startsWith('Me'), 'Me button label is Me');
  assert(markup.title === 'Go to me (H)' && markup.shortcuts === 'h', 'hover title and aria-keyshortcuts mention H');
  assert(markup.afterFit, 'Me button follows Fit in the toolbar');
  assert(markup.tooltip.includes('(H)'), 'styled tooltip mentions H');

  await page.evaluate(() => { window.__TREE.goToCentralPerson(); });
  await new Promise((r) => setTimeout(r, 450));
  const centered = await cardOffset(page, 'ravi');
  assert(centered && Math.abs(centered.dx) < 8 && Math.abs(centered.dy) < 8, 'goToCentralPerson centers Ravi (got ' + JSON.stringify(centered) + ')');

  await page.evaluate(() => {
    const ui = window.__TREE.getUi();
    ui.panX -= 280;
    ui.panY += 160;
    window.__TREE.setZoom(ui.zoom);
  });
  await new Promise((r) => setTimeout(r, 200));
  const panned = await cardOffset(page, 'ravi');
  assert(panned && (Math.abs(panned.dx) > 80 || Math.abs(panned.dy) > 80), 'panning moves Ravi off centre (got ' + JSON.stringify(panned) + ')');

  await page.click('#btn-go-to-me');
  await new Promise((r) => setTimeout(r, 450));
  const afterClick = await cardOffset(page, 'ravi');
  assert(afterClick && Math.abs(afterClick.dx) < 8 && Math.abs(afterClick.dy) < 8, 'clicking Me recenters Ravi (got ' + JSON.stringify(afterClick) + ')');

  await page.evaluate(() => {
    const ui = window.__TREE.getUi();
    ui.panX += 300;
    ui.panY -= 140;
    window.__TREE.setZoom(ui.zoom);
    document.activeElement && document.activeElement.blur && document.activeElement.blur();
    document.body.focus();
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.keyboard.press('h');
  await new Promise((r) => setTimeout(r, 450));
  const afterH = await cardOffset(page, 'ravi');
  assert(afterH && Math.abs(afterH.dx) < 8 && Math.abs(afterH.dy) < 8, 'pressing h recenters Ravi (got ' + JSON.stringify(afterH) + ')');

  await page.evaluate(() => {
    const ui = window.__TREE.getUi();
    ui.panX -= 260;
    window.__TREE.setZoom(ui.zoom);
  });
  await new Promise((r) => setTimeout(r, 150));
  const beforeIgnored = await cardOffset(page, 'ravi');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyH');
  await page.keyboard.up('Control');
  await new Promise((r) => setTimeout(r, 300));
  const afterCtrl = await cardOffset(page, 'ravi');
  assert(beforeIgnored && afterCtrl && Math.abs(afterCtrl.dx - beforeIgnored.dx) < 4, 'Ctrl+H does not jump to me');

  // Typing in an input must not steal H as a shortcut.
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.id = 'me-shortcut-probe';
    document.body.appendChild(input);
    input.focus();
  });
  await page.keyboard.press('h');
  await new Promise((r) => setTimeout(r, 300));
  const afterInput = await cardOffset(page, 'ravi');
  const typed = await page.evaluate(() => document.getElementById('me-shortcut-probe')?.value);
  assert(typed === 'h', 'H is typed into an input instead of moving the tree');
  assert(afterInput && Math.abs(afterInput.dx - afterCtrl.dx) < 4, 'H in an input does not jump to me');
  await page.evaluate(() => document.getElementById('me-shortcut-probe')?.remove());

  assert(errors.length === 0, 'no page errors: ' + errors.slice(0, 2).join(' | '));
  await page.close();
} finally {
  await browser.close();
  server.close();
}

if (failed.length) {
  console.log('FAILED ' + failed.length);
  process.exit(1);
}
console.log('PASS Me button and H shortcut jump to the central person');

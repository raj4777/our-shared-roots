// Kinship & Relationship Finder: searchable From / To pickers (BOT-33).
// The pickers reuse the share-link person picker's component (src/person-picker.js)
// and matching (filterPeopleForShare in src/share-core.js). Demo Patil / Brook data only.
// The generic app is English by default; the Marathi UI is switched on explicitly below.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST } from './app-source.mjs';
import { filterPeopleForShare } from '../src/share-core.js';
import { applyAutoMarathiNames, compactMrAuto } from '../src/names-mr.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

const p = (id, given, surname, sex, extra = {}) => { const o = { id, given, surname, sex, livingStatus: 'living', events: [], ...extra }; applyAutoMarathiNames(o); compactMrAuto(o); return o; };
const persons = {
  ravi: p('ravi', 'Ravi', 'Patil', 'M', { events: [{ id: 'e1', type: 'BIRT', date: '4 MAR 1970' }] }),
  mira: p('mira', 'Mira', 'Brook', 'F'),
  dev: p('dev', 'Dev', 'Patil', 'M'),
  harish: p('harish', 'Harish', 'Brook', 'M'),
  lila: p('lila', 'Lila', 'Brook', 'F'),
  vinod: p('vinod', 'विनोद', 'Patil', 'M')   // name entered only in Devanagari
};
const child = (id) => ({ personId: id, linkage: 'biological' });
const SA = 'owner@example.com';
const demo = {
  tree: { title: 'Demo family', id: 'd', revision: 1 },
  persons,
  families: {
    fb: { id: 'fb', partner1Id: 'harish', partner2Id: null, status: 'married', children: [child('mira'), child('lila')] },
    f1: { id: 'f1', partner1Id: 'ravi', partner2Id: 'mira', status: 'married', children: [child('dev')] },
    fv: { id: 'fv', partner1Id: 'vinod', partner2Id: null, status: 'married', children: [child('ravi')] }
  },
  accessControl: { permissions: [{ id: 'perm_super_admin', email: SA, role: 'super_admin' }] },
  changeEvents: [], changeSequence: 0, superAdminEmail: SA, centralPersonId: 'ravi'
};

// ---------------------------------------------------------------- matching (pure)
const ids = (q) => filterPeopleForShare(persons, q).map(r => r.id);
assert(ids('ravi').join() === 'ravi', "English 'ravi' finds Ravi: " + ids('ravi'));
assert(ids('रवि').join() === 'ravi', "Marathi 'रवि' finds Ravi (stored Marathi name): " + ids('रवि'));
assert(ids('RAV').join() === 'ravi', 'matching ignores case and works on a prefix');
assert(ids('vinod').join() === 'vinod', "transliteration: 'vinod' finds a person whose name was typed only in Devanagari (विनोद)");
assert(ids('विन').join() === 'vinod', "Marathi 'विन' finds the Devanagari-only person");
assert(ids('brook').sort().join() === 'harish,lila,mira', "English surname 'brook' finds the Brooks: " + ids('brook'));
assert(ids('ब्रूक').sort().join() === 'harish,lila,mira', "Marathi surname 'ब्रूक' finds the Brooks: " + ids('ब्रूक'));
assert(ids('zzz').length === 0, 'no match gives an empty list');
assert(ids('').length === 6, 'empty query lists everyone');

// ---------------------------------------------------------------- source checks
const treeSrc = fs.readFileSync(path.join(ROOT, 'src/tree.js'), 'utf8');
const adminSrc = fs.readFileSync(path.join(ROOT, 'src/admin.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
assert(/import \{ createPersonPicker \} from '\.\/person-picker\.js'/.test(treeSrc) && /import \{ createPersonPicker \} from '\.\/person-picker\.js'/.test(adminSrc), 'tree page and admin share-link picker use the same createPersonPicker component');
assert(treeSrc.includes('filterPeopleForShare(appState.persons, query)'), 'kinship pickers use the share-link matching (filterPeopleForShare)');
assert(!/<select[^>]+id="kinship-(from|to)-select"/.test(html), 'the From / To <select> elements are gone');
assert(/id="kinship-from-search"/.test(html) && /id="kinship-to-search"/.test(html), 'From / To search inputs exist');

// ---------------------------------------------------------------- page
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
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
const errs = [];

async function freshPage(width = 1100, height = 760, mobile = false) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on('pageerror', e => errs.push(String(e)));
  await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile });
  await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__TREE, { timeout: 20000 });
  return { context, page };
}
async function loadDemo(page, lang) {
  await page.evaluate((s, l) => {
    const T = window.__TREE;
    T.setUiLanguage(l);
    T.load(s);
    T.setTestWrite?.(() => ({ ok: true }));
    T.getUi().focusMode = false;
    T.invalidateTreeLayoutCache?.();
    T.renderAll();
    document.getElementById('toast-banner')?.classList.add('hidden');
  }, JSON.parse(JSON.stringify(demo)), lang);
  await new Promise(r => setTimeout(r, 300));
}
const openModal = (page) => page.evaluate(() => document.getElementById('btn-open-kinship').click());
const state = (page) => page.evaluate(() => {
  const val = (id) => document.getElementById(id).value;
  const listEl = (k) => document.getElementById(`kinship-${k}-list`);
  const items = (k) => [...listEl(k).querySelectorAll('[data-kinship-person-id]')].map(li => ({ id: li.getAttribute('data-kinship-person-id'), text: li.textContent, active: li.classList.contains('pp-active') }));
  return {
    modalOpen: !document.getElementById('modal-kinship').classList.contains('hidden'),
    fromId: val('kinship-from-select'), toId: val('kinship-to-select'),
    fromText: val('kinship-from-search'), toText: val('kinship-to-search'),
    fromOpen: !listEl('from').classList.contains('hidden'), toOpen: !listEl('to').classList.contains('hidden'),
    fromItems: items('from'), toItems: items('to'),
    focusId: document.activeElement && document.activeElement.id,
    result: document.getElementById('kinship-result-box').innerText,
    resultHead: (document.querySelector('#kinship-result-box .font-bold') || {}).textContent || '',
    expanded: document.getElementById('kinship-to-search').getAttribute('aria-expanded'),
    activedescendant: document.getElementById('kinship-to-search').getAttribute('aria-activedescendant') || ''
  };
});
async function typeInto(page, sel, text) {
  await page.click(sel);
  await page.evaluate((s) => { const el = document.querySelector(s); el.select(); }, sel);
  await page.keyboard.press('Backspace');
  await page.type(sel, text, { delay: 25 });
  await new Promise(r => setTimeout(r, 120));
}

// ---- English UI ---------------------------------------------------------
{
  const { context, page } = await freshPage();
  await loadDemo(page, 'en');
  await openModal(page);
  await new Promise(r => setTimeout(r, 300));
  let s = await state(page);
  assert(s.modalOpen, 'modal opens');
  assert(s.fromId === 'ravi' && s.fromText === 'Ravi Patil', 'default From is the central person (Ravi Patil): ' + s.fromId + ' / ' + s.fromText);
  assert(s.toId === 'mira' && s.toText === 'Mira Brook', 'default To is the next person: ' + s.toId + ' / ' + s.toText);
  assert(/Mira Brook/.test(s.resultHead) && /Ravi Patil/.test(s.resultHead), 'result is shown on open: ' + s.resultHead);
  assert(s.focusId === 'kinship-to-search' && !s.toOpen, 'cursor starts in To Person with the list closed: ' + s.focusId);

  await typeInto(page, '#kinship-to-search', 'ravi');
  s = await state(page);
  assert(s.toOpen && s.toItems.length === 1 && s.toItems[0].id === 'ravi', "typing 'ravi' filters the list to Ravi: " + JSON.stringify(s.toItems.map(i => i.text)));
  assert(s.expanded === 'true' && s.activedescendant, 'combobox aria-expanded and aria-activedescendant are set');

  await typeInto(page, '#kinship-to-search', 'brook');
  s = await state(page);
  assert(s.toItems.map(i => i.id).sort().join() === 'harish,lila,mira', "typing 'brook' lists the three Brooks: " + s.toItems.map(i => i.text).join(' | '));

  await typeInto(page, '#kinship-to-search', 'रवि');
  s = await state(page);
  assert(s.toItems.length === 1 && s.toItems[0].id === 'ravi', "typing Marathi 'रवि' finds Ravi in the English UI: " + JSON.stringify(s.toItems));
  await typeInto(page, '#kinship-to-search', 'vinod');
  s = await state(page);
  assert(s.toItems.length === 1 && s.toItems[0].id === 'vinod', "transliteration in the UI: 'vinod' finds विनोद Patil: " + JSON.stringify(s.toItems));

  await typeInto(page, '#kinship-to-search', 'zzzz');
  s = await state(page);
  assert(s.toOpen && s.toItems.length === 0 && /No matching people/.test(await page.evaluate(() => document.getElementById('kinship-to-list').textContent)), 'no match shows "No matching people"');
  await page.keyboard.press('Enter');
  s = await state(page);
  assert(s.toId === 'mira' && s.modalOpen, 'Enter with no match changes nothing');

  // keyboard: type, arrows, Enter
  await typeInto(page, '#kinship-to-search', 'brook');
  s = await state(page);
  const first = s.toItems.findIndex(i => i.active);
  assert(first === 0, 'first match is highlighted after typing: ' + first);
  await page.keyboard.press('ArrowDown');
  s = await state(page);
  assert(s.toItems.findIndex(i => i.active) === 1, 'ArrowDown moves the highlight');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  s = await state(page);
  assert(s.toItems.findIndex(i => i.active) === s.toItems.length - 1, 'ArrowUp wraps to the last match');
  await page.keyboard.press('ArrowUp');
  s = await state(page);
  const wanted = s.toItems[s.toItems.findIndex(i => i.active)];
  assert(wanted && wanted.id === 'lila', 'ArrowUp again lands on the middle match (Lila): ' + (wanted && wanted.id));
  await page.keyboard.press('Enter');
  s = await state(page);
  assert(s.toId === 'lila' && !s.toOpen && s.modalOpen, 'Enter picks the highlighted person and closes only the list: ' + s.toId);
  assert(s.toText === 'Lila Brook', 'input shows the picked name: ' + s.toText);
  assert(s.resultHead.includes('Lila Brook') && s.resultHead.includes('Ravi Patil'), 'result updates for the new To person: ' + s.resultHead);

  // Esc: closes the list first, the dialog second
  await typeInto(page, '#kinship-to-search', 'dev');
  s = await state(page);
  assert(s.toOpen, 'list is open before Esc');
  await page.keyboard.press('Escape');
  s = await state(page);
  assert(!s.toOpen && s.modalOpen, 'first Esc closes the list only; dialog stays open');
  assert(s.toText === 'Lila Brook', 'Esc restores the picked name instead of the half-typed text: ' + s.toText);
  await page.keyboard.press('Escape');
  s = await state(page);
  assert(!s.modalOpen, 'second Esc closes the dialog');

  // click selection in From, then Highlight on Tree still works
  await openModal(page);
  await new Promise(r => setTimeout(r, 200));
  await typeInto(page, '#kinship-from-search', 'harish');
  s = await state(page);
  assert(s.fromOpen && s.fromItems.length === 1, 'From picker filters too: ' + JSON.stringify(s.fromItems));
  await page.click('#kinship-from-list [data-kinship-person-id="harish"]');
  s = await state(page);
  assert(s.fromId === 'harish' && !s.fromOpen && s.fromText === 'Harish Brook', 'clicking a match picks it: ' + s.fromId + ' / ' + s.fromText);
  await typeInto(page, '#kinship-to-search', 'dev');
  await page.click('#kinship-to-list [data-kinship-person-id="dev"]');
  s = await state(page);
  assert(s.toId === 'dev' && /Dev Patil/.test(s.resultHead) && /Harish Brook/.test(s.resultHead), 'result still computes after both are picked: ' + s.resultHead);
  assert(/Harish Brook → |Harish Brook\s*→/.test(s.result) || s.result.includes('→'), 'result still shows the path line: ' + s.result.replace(/\n/g, ' / '));
  const expectedHead = s.resultHead;
  await page.click('#btn-highlight-kinship');
  await new Promise(r => setTimeout(r, 250));
  const hl = await page.evaluate(() => ({
    modalHidden: document.getElementById('modal-kinship').classList.contains('hidden'),
    banner: document.getElementById('kinship-banner-text').textContent,
    bannerHidden: document.getElementById('kinship-banner').classList.contains('hidden'),
    highlighted: !!window.__TREE.getUi().highlightedKinship,
    path: (window.__TREE.getUi().highlightedKinship || {}).pathIds || []
  }));
  assert(hl.modalHidden && !hl.bannerHidden && hl.highlighted, 'Highlight on Tree closes the dialog, shows the banner and sets the highlight');
  assert(hl.banner === expectedHead, 'banner text equals the result sentence: ' + hl.banner);
  assert(hl.path[0] === 'harish' && hl.path[hl.path.length - 1] === 'dev', 'highlighted path runs From → To: ' + hl.path.join('>'));
  await context.close();
}

// ---- Marathi UI ---------------------------------------------------------
{
  const { context, page } = await freshPage();
  await loadDemo(page, 'mr');
  await openModal(page);
  await new Promise(r => setTimeout(r, 300));
  let s = await state(page);
  assert(s.fromText === 'रवि पाटील' && s.toText === 'मीरा ब्रूक', 'Marathi UI shows Marathi names in the pickers: ' + s.fromText + ' / ' + s.toText);
  assert(/मीरा ब्रूक/.test(s.resultHead) && /रवि पाटील/.test(s.resultHead) && /आहे/.test(s.resultHead), 'result is the Marathi sentence: ' + s.resultHead);

  await typeInto(page, '#kinship-to-search', 'ravi');
  s = await state(page);
  assert(s.toItems.length === 1 && s.toItems[0].id === 'ravi' && /रवि पाटील/.test(s.toItems[0].text), "Marathi UI: typing English 'ravi' finds रवि पाटील: " + JSON.stringify(s.toItems));
  assert(/Ravi Patil/.test(await page.evaluate(() => document.getElementById('kinship-to-list').textContent)), 'the other script is shown under the name');
  await typeInto(page, '#kinship-to-search', 'हरी');
  s = await state(page);
  assert(s.toItems.length === 1 && s.toItems[0].id === 'harish', "Marathi UI: typing Marathi 'हरी' finds हरीश ब्रूक: " + JSON.stringify(s.toItems));
  await typeInto(page, '#kinship-to-search', 'zzz');
  assert(/कोणतीही व्यक्ती सापडली नाही/.test(await page.evaluate(() => document.getElementById('kinship-to-list').textContent)), 'Marathi "no match" text');
  await typeInto(page, '#kinship-to-search', 'dev');
  await page.keyboard.press('Enter');
  s = await state(page);
  assert(s.toId === 'dev' && /देव पाटील/.test(s.toText) && /देव पाटील/.test(s.resultHead) && /रवि पाटील/.test(s.resultHead) && /आहे/.test(s.resultHead), 'Marathi UI: keyboard pick computes the Marathi sentence: ' + s.resultHead);
  await context.close();
}

// ---- Mobile (touch) -----------------------------------------------------
{
  const { context, page } = await freshPage(390, 760, true);
  await loadDemo(page, 'en');
  await openModal(page);
  await new Promise(r => setTimeout(r, 300));
  await page.tap('#kinship-to-search');
  await page.evaluate(() => document.getElementById('kinship-to-search').select());
  await page.keyboard.press('Backspace');
  await page.keyboard.type('lil', { delay: 30 });
  await new Promise(r => setTimeout(r, 150));
  let s = await state(page);
  assert(s.toOpen && s.toItems.length === 1 && s.toItems[0].id === 'lila', 'mobile: typing filters the list: ' + JSON.stringify(s.toItems));
  const geo = await page.evaluate(() => {
    const r = document.getElementById('kinship-to-list').getBoundingClientRect();
    const i = document.getElementById('kinship-to-search');
    return { left: r.left, right: r.right, top: r.top, w: window.innerWidth, inputSize: parseFloat(getComputedStyle(i).fontSize), inputW: i.getBoundingClientRect().width };
  });
  assert(geo.left >= 0 && geo.right <= geo.w, 'mobile: the list stays inside the screen width: ' + JSON.stringify(geo));
  assert(geo.inputSize >= 16, 'mobile: input font is at least 16px so the browser does not zoom: ' + geo.inputSize);
  assert(geo.inputW > 200, 'mobile: the two pickers stack, so each is wide enough to read: ' + geo.inputW);
  await page.tap('#kinship-to-list [data-kinship-person-id="lila"]');
  await new Promise(r => setTimeout(r, 200));
  s = await state(page);
  assert(s.toId === 'lila' && !s.toOpen && /Lila Brook/.test(s.resultHead), 'mobile: tapping a match picks it and computes the result: ' + s.resultHead);
  await page.tap('#kinship-from-search');
  await new Promise(r => setTimeout(r, 200));
  s = await state(page);
  assert(s.fromOpen && s.fromItems.length === 6, 'mobile: tapping a picker opens the whole list to scroll or type: ' + s.fromItems.length);
  await page.tap('#kinship-to-wrap label');
  await new Promise(r => setTimeout(r, 200));
  s = await state(page);
  assert(!s.fromOpen, 'mobile: tapping outside closes the list and restores the name: ' + s.fromText);
  await context.close();
}

await browser.close();
server.close();
assert(errs.length === 0, 'no page errors: ' + errs.join(' | '));
if (failed.length) { console.log('\nFAILED ' + failed.length); process.exit(1); }
console.log('PASS kinship search pickers');

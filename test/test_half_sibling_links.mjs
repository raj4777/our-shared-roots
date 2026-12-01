// Regression: a man with two wives who are sisters. The two children share a father, so
// they are half-brothers (Marathi: सावत्र भाऊ), never an "in-law relative" and never
// "the son of a step-father". Also covers the "Tidy family links" tool that removes an
// unedited "Partner" placeholder and re-attaches a child left on a one-parent family.
// Demo names only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST, readApp } from './app-source.mjs';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

const html = readApp('index.html');
assert(html.includes('id="btn-tidy-links-menu"'), 'the Tools menu has a Tidy family links item');

const P = (id, given, surname, sex, ls = 'living') => ({ id, given, surname, sex, livingStatus: ls, events: [] });
const kid = (id) => ({ personId: id, linkage: 'biological' });
function fixture(shape, opts = {}) {
  const persons = {
    ravi: P('ravi', 'Ravi', 'Patil', 'M'),
    mira: P('mira', 'Mira', 'Brook', 'F'),
    lila: P('lila', 'Lila', 'Brook', 'F', 'deceased'),
    hari: P('hari', 'Hari', 'Brook', 'M', 'deceased'),
    gita: P('gita', 'Gita', 'Brook', 'F', 'deceased'),
    dev: P('dev', 'Dev', 'Patil', 'M'),
    kiran: P('kiran', 'Kiran', 'Patil', opts.kiranSex || 'M'),
    ph: P('ph', 'Partner', 'Patil', 'F')
  };
  const families = {
    fb: { id: 'fb', partner1Id: 'hari', partner2Id: 'gita', status: 'married', children: [kid('mira'), kid('lila')] },
    f1: { id: 'f1', partner1Id: 'ravi', partner2Id: 'mira', status: 'married', children: [kid('dev')] }
  };
  if (shape === 'clean') {
    families.f2 = { id: 'f2', partner1Id: 'ravi', partner2Id: 'lila', status: 'married', children: [kid('kiran')] };
  } else if (shape === 'orphan-empty-slot') {
    families.f2 = { id: 'f2', partner1Id: null, partner2Id: 'lila', status: 'married', children: [kid('kiran')] };
    families.f3 = { id: 'f3', partner1Id: 'ravi', partner2Id: 'lila', status: 'married', marriageDate: '2001', children: [] };
    families.f4 = { id: 'f4', partner1Id: 'ravi', partner2Id: 'ph', status: 'married', children: [] };
  } else if (shape === 'orphan-placeholder-parent') {
    families.f2 = { id: 'f2', partner1Id: 'lila', partner2Id: 'ph', status: 'married', children: [kid('kiran')] };
    families.f3 = { id: 'f3', partner1Id: 'ravi', partner2Id: 'lila', status: 'married', children: [] };
  }
  if (shape === 'clean') delete persons.ph;
  if (opts.editPlaceholder) persons.ph.bio = 'Written by the family';
  if (opts.renamePlaceholder) persons.ph.given = 'Sita';
  return {
    tree: { title: 'Half-sibling demo', id: 'demo', revision: 1 },
    persons, families, accessControl: { permissions: [] }, changeEvents: [], changeSequence: 0,
    superAdminEmail: 'sa@example.com', centralPersonId: 'ravi'
  };
}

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
const page = await browser.newPage();
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.setViewport({ width: 1440, height: 900 });
await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => window.__TREE, { timeout: 15000 });

async function kin(state, a, b) {
  return page.evaluate((s, a, b) => {
    const T = window.__TREE;
    T.load(s);
    T.setTestWrite?.(() => ({ ok: true }));
    const k = T.computeKinship(a, b);
    T.setUiLanguage('mr');
    const mr = T.formatKinshipOfSentence(k, a, b);
    const mrLabel = T.formatKinshipInspectorLabel(k, a, b);
    T.setUiLanguage('en');
    return { en: k && k.title, mr, mrLabel, pattern: k && k.pattern, steps: k && k.path.length - 1 };
  }, state, a, b);
}

// 1. Clean data: one shared father is a half-brother, both ways, in English and Marathi.
for (const [a, b] of [['dev', 'kiran'], ['kiran', 'dev']]) {
  const r = await kin(fixture('clean'), a, b);
  assert(r.en === 'Half-brother', `clean data ${a}->${b}: English is Half-brother (got ${r.en})`);
  assert(r.mr.endsWith('चा सावत्र भाऊ आहे') && !r.mr.includes('वडिलां') && !r.mr.includes('आईचा'), `clean data ${a}->${b}: Marathi sentence is सावत्र भाऊ (got ${r.mr})`);
  assert(r.mrLabel === 'तुमचा सावत्र भाऊ', `clean data ${a}->${b}: Marathi label is तुमचा सावत्र भाऊ (got ${r.mrLabel})`);
  assert(r.steps === 2, `clean data ${a}->${b}: the shared-father path wins over the sisters' parents (${r.steps} steps)`);
}
const girl = await kin(fixture('clean', { kiranSex: 'F' }), 'dev', 'kiran');
assert(girl.en === 'Half-sister' && girl.mr.includes('सावत्र बहीण'), `a half-sister reads Half-sister / सावत्र बहीण (got ${girl.en} / ${girl.mr})`);

// 2. The leftover shapes: never "in-law", never "step-father's son".
for (const shape of ['orphan-empty-slot', 'orphan-placeholder-parent']) {
  for (const [a, b] of [['dev', 'kiran'], ['kiran', 'dev']]) {
    const r = await kin(fixture(shape), a, b);
    assert(r.en === 'Stepbrother', `${shape} ${a}->${b}: English is Stepbrother, not an in-law (got ${r.en})`);
    assert(r.mr.endsWith('चा सावत्र भाऊ आहे') && !r.mr.includes('वडिलां') && !r.mr.includes('आईचा'), `${shape} ${a}->${b}: Marathi is सावत्र भाऊ (got ${r.mr})`);
  }
}
const stepSister = await kin(fixture('orphan-empty-slot', { kiranSex: 'F' }), 'dev', 'kiran');
assert(stepSister.en === 'Stepsister' && stepSister.mr.includes('सावत्र बहीण'), `a step-sister reads Stepsister / सावत्र बहीण (got ${stepSister.en} / ${stepSister.mr})`);

// 3. A person's own spouse's relatives are still in-laws (the new rule is only parent -> spouse -> child).
const inlaw = await kin(fixture('clean'), 'ravi', 'gita');
assert(inlaw.en === 'In-Law / Spouse Relative' || inlaw.en.includes('Mother') || inlaw.en.includes('In-Law'), `a wife's mother is still an in-law (got ${inlaw.en})`);

// 4. Tidy plan and apply, per shape.
async function tidy(state) {
  return page.evaluate((s) => {
    const T = window.__TREE;
    T.load(s);
    T.setTestWrite?.(() => ({ ok: true }));
    const plan = T.planFamilyLinkTidy(T.getState());
    const stateBefore = JSON.stringify(T.getState().families) + JSON.stringify(Object.keys(T.getState().persons));
    window.confirm = () => true;
    T.runFamilyLinkTidy();
    const st = T.getState();
    const k = T.computeKinship('dev', 'kiran');
    const out = {
      plan: { moves: plan.moves.length, placeholders: plan.placeholders },
      title: k && k.title,
      families: Object.keys(st.families).sort(),
      kidsOfUnion: (st.families.f3 && st.families.f3.children || []).map(c => c.personId),
      marriageDate: st.families.f3 && st.families.f3.marriageDate,
      hasPlaceholder: Boolean(st.persons.ph),
      cards: [...document.querySelectorAll('[data-person-card]')].length
    };
    T.undo();
    const stUndo = T.getState();
    out.undoRestored = (JSON.stringify(stUndo.families) + JSON.stringify(Object.keys(stUndo.persons))) === stateBefore;
    return out;
  }, state);
}
const t1 = await tidy(fixture('orphan-empty-slot'));
assert(t1.plan.moves === 1 && t1.plan.placeholders.join() === 'ph', 'plan: one child move and one placeholder removal');
assert(t1.title === 'Half-brother', `after tidy the pair are Half-brothers (got ${t1.title})`);
assert(!t1.hasPlaceholder && t1.kidsOfUnion.join() === 'kiran' && t1.marriageDate === '2001', 'the child sits under the real union, which keeps its marriage date, and the placeholder is gone');
assert(!t1.families.includes('f2') && !t1.families.includes('f4'), 'the one-parent family and the placeholder union are removed');
assert(t1.undoRestored, 'Undo brings the tree back exactly');
const t2 = await tidy(fixture('orphan-placeholder-parent'));
assert(t2.plan.moves === 1 && t2.title === 'Half-brother' && !t2.hasPlaceholder, 'a placeholder standing in as the other parent is replaced by the real spouse');
const t3 = await tidy(fixture('clean'));
assert(t3.plan.moves === 0 && t3.plan.placeholders.length === 0, 'clean data: nothing to tidy');

// 5. Placeholders that were edited or renamed are never touched.
const t4 = await tidy(fixture('orphan-empty-slot', { editPlaceholder: true }));
assert(t4.plan.moves === 1 && t4.plan.placeholders.length === 0 && t4.hasPlaceholder === true, 'a placeholder with notes is kept (only the child link is fixed)');
const t5 = await tidy(fixture('orphan-empty-slot', { renamePlaceholder: true }));
assert(t5.plan.placeholders.length === 0 && t5.hasPlaceholder === true, 'a renamed placeholder is kept');

assert(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
await browser.close();
server.close();
console.log(failed.length ? `\n${failed.length} FAILED` : '\nAll half-sibling checks passed');
process.exit(failed.length ? 1 : 0);

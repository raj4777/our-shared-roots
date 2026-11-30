import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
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

const treeSrc = fs.readFileSync(path.join(ROOT, 'src/tree.js'), 'utf8');
assert(treeSrc.includes('function assignRouteGenerations') && treeSrc.includes('function getRoutePersonIds') && treeSrc.includes('isKinshipRouteViewActive'), 'route-mode generation helpers exist in tree.js');
assert(!/path:\s*['"]\/workspace/.test(fs.readFileSync(path.join(ROOT, 'test/test_kinship_route.mjs'), 'utf8')), 'route test does not write to a hardcoded /workspace path');

// Synthetic Harbor/Shore/Vale demo: second cousins through a common ancestor
// couple, a married-in spouse with parents in the tree, and an off-path deep
// marriage that stretches generations in the full tree.
function buildRouteDemo() {
  const p = (id, given, surname, sex) => ({ id, given, surname, sex, events: [] });
  const persons = {
    p_ca_f: p('p_ca_f', 'Edmund', 'Harbor', 'M'),
    p_ca_m: p('p_ca_m', 'Ada', 'Harbor', 'F'),
    p_blake: p('p_blake', 'Blake', 'Harbor', 'M'),
    p_blair: p('p_blair', 'Blair', 'Harbor', 'F'),
    p_morgan: p('p_morgan', 'Morgan', 'Harbor', 'M'),
    p_maude: p('p_maude', 'Maude', 'Harbor', 'F'),
    p_drew: p('p_drew', 'Drew', 'Harbor', 'M'),
    p_clara: p('p_clara', 'Clara', 'Harbor', 'F'),
    p_colin: p('p_colin', 'Colin', 'Shore', 'M'),
    p_prim: p('p_prim', 'Primrose', 'Harbor', 'F'),
    p_paul: p('p_paul', 'Paul', 'Harbor', 'M'),
    p_ellis: p('p_ellis', 'Ellis', 'Harbor', 'F'),
    p_gale: p('p_gale', 'Gale', 'Harbor', 'F'),
    p_ivan: p('p_ivan', 'Ivan', 'Shore', 'M'),
    p_iris: p('p_iris', 'Iris', 'Shore', 'F'),
    p_rex: p('p_rex', 'Rex', 'Vale', 'M'),
    p_mira: p('p_mira', 'Mira', 'Vale', 'F'),
    p_otto: p('p_otto', 'Otto', 'Vale', 'M'),
    p_olive: p('p_olive', 'Olive', 'Vale', 'F'),
    p_nora: p('p_nora', 'Nora', 'Vale', 'F'),
    p_nigel: p('p_nigel', 'Nigel', 'Vale', 'M'),
    p_dahlia: p('p_dahlia', 'Dahlia', 'Vale', 'F')
  };
  const fam = (id, a, b, kids) => ({
    id, partner1Id: a, partner2Id: b, status: 'married',
    children: kids.map(personId => ({ personId, linkage: 'biological' }))
  });
  const families = {
    f_ca: fam('f_ca', 'p_ca_f', 'p_ca_m', ['p_blake', 'p_clara']),
    f_blake_blair: fam('f_blake_blair', 'p_blake', 'p_blair', ['p_morgan']),
    f_morgan: fam('f_morgan', 'p_morgan', 'p_maude', ['p_drew']),
    f_blake_dahlia: fam('f_blake_dahlia', 'p_blake', 'p_dahlia', []),
    f_clara_colin: fam('f_clara_colin', 'p_clara', 'p_colin', ['p_prim']),
    f_prim: fam('f_prim', 'p_prim', 'p_paul', ['p_ellis']),
    f_ellis: fam('f_ellis', 'p_ellis', null, ['p_gale']),
    f_ivan: fam('f_ivan', 'p_ivan', 'p_iris', ['p_colin']),
    f_rex: fam('f_rex', 'p_rex', 'p_mira', ['p_otto']),
    f_otto: fam('f_otto', 'p_otto', 'p_olive', ['p_nora']),
    f_nora: fam('f_nora', 'p_nora', 'p_nigel', ['p_dahlia'])
  };
  return {
    persons,
    families,
    centralPersonId: 'p_ca_f',
    selectedPersonId: 'p_drew',
    superAdminEmail: 'owner@example.com',
    tree: { name: 'Harbor Family', revision: 1 }
  };
}

function layoutFacts(layout, state) {
  const gen = layout.generations || {};
  const ids = Object.keys(layout.nodes || {});
  const parentChild = [];
  const spouses = [];
  Object.values(state.families || {}).forEach(f => {
    const p1 = f.partner1Id, p2 = f.partner2Id;
    if (p1 && p2 && gen[p1] != null && gen[p2] != null) spouses.push([p1, p2, gen[p1], gen[p2]]);
    const parents = [p1, p2].filter(id => gen[id] != null);
    (f.children || []).forEach(c => {
      if (gen[c.personId] == null) return;
      parents.forEach(pid => parentChild.push([pid, c.personId, gen[pid], gen[c.personId]]));
    });
  });
  return { ids, gen, parentChild, spouses, maxGen: layout.maxGen };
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
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.setViewport({ width: 1800, height: 1100, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => window.__TREE && window.__TREE.computeTreeLayout, { timeout: 20000 });

const demo = buildRouteDemo();

const fullTree = await page.evaluate((demo) => {
  window.__TREE.load(demo);
  const ui = window.__TREE.getUi();
  ui.highlightedKinship = null;
  ui.focusMode = false;
  window.__TREE.invalidateTreeLayoutCache();
  window.__TREE.renderAll();
  const layout = window.__TREE.computeTreeLayout();
  const state = window.__TREE.getState();
  return {
    people: Object.keys(layout.nodes).length,
    route: window.__TREE.isKinshipRouteViewActive(),
    gen: layout.generations,
    blakeSpan: layout.generations.p_blake - layout.generations.p_ca_f,
    drew: layout.generations.p_drew,
    ellis: layout.generations.p_ellis
  };
}, demo);

assert(fullTree.people === Object.keys(demo.persons).length, 'the normal tree still shows every person: ' + fullTree.people);
assert(fullTree.route === false, 'the normal tree is not in route mode');
assert(fullTree.blakeSpan > 1, 'the full tree still lets an off-path marriage stretch a child below their parents (unchanged): blake span ' + fullTree.blakeSpan);
assert(fullTree.drew !== fullTree.ellis, 'in the full tree the second cousins land on different rows because of that stretch: ' + fullTree.drew + ' vs ' + fullTree.ellis);

const route = await page.evaluate((demo) => {
  window.__TREE.load(demo);
  const res = window.__TREE.computeKinship('p_drew', 'p_ellis');
  const ui = window.__TREE.getUi();
  ui.highlightedKinship = res;
  ui.focusMode = false;
  ui.inspectorOpen = false;
  const st = window.__TREE.getState();
  const name = (id) => window.__TREE.getDisplayName(st.persons[id]);
  const banner = document.getElementById('kinship-banner');
  const text = document.getElementById('kinship-banner-text');
  if (text && res) text.textContent = `${name('p_drew')} is ${res.title} of ${name('p_ellis')}`;
  banner?.classList.remove('hidden');
  document.getElementById('toast-banner')?.classList.add('hidden');
  window.__TREE.invalidateTreeLayoutCache();
  window.__TREE.renderAll();
  const layout = window.__TREE.computeTreeLayout();
  const facts = {
    title: res && res.title,
    pathIds: res && res.pathIds,
    route: window.__TREE.isKinshipRouteViewActive(),
    routeIds: [...window.__TREE.getRoutePersonIds(res)].sort(),
    gen: layout.generations,
    maxGen: layout.maxGen,
    ids: Object.keys(layout.nodes).sort(),
    banner: text?.textContent || '',
    genLabels: [...document.querySelectorAll('[class*="tracking-wider"]')].map(el => el.textContent.trim()).filter(t => /^GEN /.test(t))
  };
  const state = window.__TREE.getState();
  facts.edges = [];
  facts.spouses = [];
  Object.values(state.families).forEach(f => {
    const g = layout.generations;
    if (f.partner1Id && f.partner2Id && g[f.partner1Id] != null && g[f.partner2Id] != null) {
      facts.spouses.push({ a: f.partner1Id, b: f.partner2Id, ga: g[f.partner1Id], gb: g[f.partner2Id] });
    }
    const parents = [f.partner1Id, f.partner2Id].filter(id => g[id] != null);
    (f.children || []).forEach(c => {
      if (g[c.personId] == null) return;
      parents.forEach(pid => facts.edges.push({ parent: pid, child: c.personId, gp: g[pid], gc: g[c.personId] }));
    });
  });
  return facts;
}, demo);

assert(route.title === '2nd Cousin', 'kinship title is 2nd Cousin: ' + route.title);
assert(route.route === true, 'highlighting a path enters route mode');
assert(route.banner.includes('2nd Cousin'), 'the route banner names the relationship: ' + route.banner);

const unexpected = route.ids.filter(id => ['p_rex', 'p_mira', 'p_otto', 'p_olive', 'p_gale'].includes(id));
assert(unexpected.length === 0, 'off-path Vale ancestors and the deeper cousin are hidden in route mode: ' + unexpected.join(','));
for (const id of ['p_ca_f', 'p_ca_m', 'p_blake', 'p_blair', 'p_morgan', 'p_maude', 'p_drew', 'p_clara', 'p_colin', 'p_prim', 'p_paul', 'p_ellis', 'p_ivan', 'p_iris', 'p_dahlia', 'p_nora', 'p_nigel']) {
  assert(route.ids.includes(id), id + ' appears in the route view');
}

const badEdges = route.edges.filter(e => e.gc !== e.gp + 1);
assert(badEdges.length === 0, 'every parent-child edge in the route view spans exactly one row: ' + JSON.stringify(badEdges));
const badSpouses = route.spouses.filter(s => s.ga !== s.gb);
assert(badSpouses.length === 0, 'every spouse pair in the route view shares a row: ' + JSON.stringify(badSpouses));

assert(route.gen.p_ca_f === 0 && route.gen.p_ca_m === 0, 'the common ancestor couple sits in GEN I: ' + route.gen.p_ca_f + ',' + route.gen.p_ca_m);
assert(route.genLabels[0] === 'GEN I', 'the top swimlane is labelled GEN I: ' + JSON.stringify(route.genLabels));
assert(route.gen.p_blake === 1 && route.gen.p_clara === 1 && route.gen.p_colin === 1 && route.gen.p_blair === 1, 'the first generation below the ancestors shares a row, including the married-in spouse: ' + JSON.stringify({ blake: route.gen.p_blake, clara: route.gen.p_clara, colin: route.gen.p_colin }));
assert(route.gen.p_ivan === 0 && route.gen.p_iris === 0, 'the married-in spouse’s parents sit one row above them: ' + route.gen.p_ivan + ',' + route.gen.p_iris);
assert(route.gen.p_morgan === 2 && route.gen.p_prim === 2, 'both blood lines descend one row per generation: morgan=' + route.gen.p_morgan + ' prim=' + route.gen.p_prim);
assert(route.gen.p_drew === route.gen.p_ellis && route.gen.p_drew === 3, 'the second cousins share a generation: drew=' + route.gen.p_drew + ' ellis=' + route.gen.p_ellis);
assert(route.gen.p_dahlia === route.gen.p_blake && route.gen.p_nora === route.gen.p_dahlia - 1, 'Blake’s other spouse attaches to his true generation, with her parents one row above');

const removed = await page.evaluate((demo) => {
  window.__TREE.load(demo);
  const res = window.__TREE.computeKinship('p_drew', 'p_gale');
  const ui = window.__TREE.getUi();
  ui.highlightedKinship = res;
  ui.focusMode = false;
  window.__TREE.invalidateTreeLayoutCache();
  window.__TREE.renderAll();
  const layout = window.__TREE.computeTreeLayout();
  return {
    title: res && res.title,
    drew: layout.generations.p_drew,
    ellis: layout.generations.p_ellis,
    gale: layout.generations.p_gale,
    shown: !!layout.nodes.p_gale
  };
}, demo);

assert(/1x removed/.test(removed.title || ''), 'Drew and Gale are 2nd cousins once removed: ' + removed.title);
assert(removed.shown && removed.gale === removed.drew + 1, 'a genuinely deeper endpoint stays one row below the shallower cousin, not forced onto the same row: ' + JSON.stringify(removed));
assert(removed.ellis === removed.drew, 'Gale’s parent Ellis still shares Drew’s generation: ' + JSON.stringify(removed));

const cleared = await page.evaluate(() => {
  window.__TREE.getUi().highlightedKinship = null;
  document.getElementById('kinship-banner')?.classList.add('hidden');
  window.__TREE.invalidateTreeLayoutCache();
  window.__TREE.renderAll();
  const layout = window.__TREE.computeTreeLayout();
  return { route: window.__TREE.isKinshipRouteViewActive(), people: Object.keys(layout.nodes).length };
});
assert(cleared.route === false && cleared.people === Object.keys(demo.persons).length, 'Clear returns to the full tree: ' + JSON.stringify(cleared));

assert(errs.length === 0, 'no page errors: ' + errs.join(' | '));

await browser.close();
server.close();
if (failed.length) {
  console.log('\n' + failed.length + ' kinship route tests failed');
  process.exit(1);
}
console.log('\nAll kinship route tests passed');

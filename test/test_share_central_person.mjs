// Per-link central person: share-link picker (#1) and guest-doc fallback (#5).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from './lib/puppeteer.mjs';
import { DIST, screenshotOutDir, keepScreenshot } from './app-source.mjs';
import * as SC from '../src/share-core.js';
import { applyAutoMarathiNames, compactMrAuto } from '../src/names-mr.js';

const OUT = screenshotOutDir();
const WORKSPACE_SHOTS = screenshotOutDir(); // do not overwrite private /workspace/share-picker-*.png
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

const SA = 'owner@example.com';

function decorate(p) {
  applyAutoMarathiNames(p);
  compactMrAuto(p);
  return p;
}

function buildPatilDemo() {
  const persons = {
    p_father: decorate({ id: 'p_father', given: 'Ramesh', surname: 'Patil', sex: 'M', livingStatus: 'deceased', events: [{ id: 'e1', type: 'BIRT', date: '1 JAN 1950' }, { id: 'e2', type: 'DEAT', date: '1 JAN 2010' }], emails: [] }),
    p_mother: decorate({ id: 'p_mother', given: 'Lata', surname: 'Patil', sex: 'F', livingStatus: 'deceased', events: [{ id: 'e3', type: 'BIRT', date: '2 FEB 1952' }, { id: 'e4', type: 'DEAT', date: '2 FEB 2012' }], emails: [] }),
    p_suresh: decorate({ id: 'p_suresh', given: 'Suresh', surname: 'Patil', sex: 'M', livingStatus: 'living', events: [{ id: 'e5', type: 'BIRT', date: '10 JAN 1975' }], emails: [] }),
    p_meera: decorate({ id: 'p_meera', given: 'Meera', surname: 'Patil', altName: 'Joshi', sex: 'F', livingStatus: 'living', events: [{ id: 'e6', type: 'BIRT', date: '20 FEB 1977' }], emails: [] }),
    p_amit: decorate({ id: 'p_amit', given: 'Amit', surname: 'Patil', sex: 'M', livingStatus: 'living', events: [{ id: 'e7', type: 'BIRT', date: '15 JUN 1978' }], emails: [] })
  };
  return {
    tree: { id: 'tree-demo', title: 'Demo Patil Family', revision: 1 },
    persons,
    families: {
      f_parents: { id: 'f_parents', partner1Id: 'p_father', partner2Id: 'p_mother', status: 'married', children: [{ personId: 'p_suresh', linkage: 'biological' }, { personId: 'p_amit', linkage: 'biological' }] },
      f_couple: { id: 'f_couple', partner1Id: 'p_suresh', partner2Id: 'p_meera', status: 'married', children: [] }
    },
    centralPersonId: 'p_suresh',
    accessControl: { permissions: [{ id: 'perm_super_admin', email: SA, role: 'super_admin' }], auditLog: [] },
    changeEvents: [],
    changeSequence: 1,
    superAdminEmail: SA
  };
}

const demo = buildPatilDemo();

// ---------------------------------------------------------------- unit
assert(SC.readShareFocusIdFromConfig({ centralPersonId: 'p_amit', focusPersonId: 'p_suresh' }) === 'p_amit', 'config reader prefers centralPersonId over the older focusPersonId');
assert(SC.readShareFocusIdFromConfig({ focusPersonId: 'p_suresh' }) === 'p_suresh', 'config reader falls back to focusPersonId on older documents');
assert(SC.readShareFocusIdFromConfig({ centralPersonId: '', focusPersonId: '' }) === '', 'empty stored ids mean no focus');
assert(JSON.stringify(SC.shareLinkFocusFields('p_amit')) === JSON.stringify({ focusPersonId: 'p_amit', centralPersonId: 'p_amit' }), 'link writes keep focusPersonId and centralPersonId in sync');
assert(JSON.stringify(SC.shareLinkFocusFields('')) === JSON.stringify({ focusPersonId: '', centralPersonId: '' }), 'clearing the focus writes empty strings for both fields');

assert(SC.resolveViewPersonId(demo.persons, 'p_meera', 'p_amit', 'p_suresh') === 'p_meera', 'precedence: explicit URL id wins');
assert(SC.resolveViewPersonId(demo.persons, '', 'p_amit', 'p_suresh') === 'p_amit', 'precedence: stored link id is used when the URL has no p=');
assert(SC.resolveViewPersonId(demo.persons, '', '', 'p_suresh') === 'p_suresh', 'precedence: tree default root is used when nothing is stored');
assert(SC.resolveViewPersonId(demo.persons, 'nobody', 'deleted', 'p_suresh') === 'p_suresh', 'a deleted or unknown id falls back to the default root');
assert(SC.resolveViewPersonId(demo.persons, 'nobody') === 'p_father', 'with no usable fallback, the first person in the tree is used');

const labelled = SC.personShareLabel(demo.persons.p_amit);
assert(/Amit Patil/.test(labelled) && /अमित/.test(labelled) && /1978/.test(labelled), 'share picker labels include the Latin name, Marathi name and birth year');
assert(SC.filterPeopleForShare(demo.persons, 'अमित').map(r => r.id).join() === 'p_amit', 'the picker is searchable by a Marathi given name');
assert(SC.filterPeopleForShare(demo.persons, 'Amit').map(r => r.id).join() === 'p_amit', 'the picker is searchable by a Latin given name');
assert(SC.filterPeopleForShare(demo.persons, 'पाटील').some(r => r.id === 'p_suresh'), 'the picker is searchable by a Marathi surname');

const noFocus = SC.redactStateForGuest(demo);
assert(noFocus.centralPersonId === 'p_suresh' && noFocus.shareFocusPersonId === null, 'guest payload keeps the tree default and has no per-link focus when none was stored');
const withFocus = SC.redactStateForGuest(demo, { shareFocusPersonId: 'p_amit' });
assert(withFocus.shareFocusPersonId === 'p_amit' && withFocus.centralPersonId === 'p_suresh', 'guest payload serves the per-link id alongside the tree default');
assert(withFocus.persons.p_amit && withFocus.persons.p_suresh, 'the focused person and the default root both remain in the redacted persons map');
const gone = SC.redactStateForGuest(demo, { shareFocusPersonId: 'nobody' });
assert(gone.shareFocusPersonId === null && gone.centralPersonId === 'p_suresh', 'a stored id that is not in the tree is dropped from the guest payload');

const fields = SC.buildGuestDocFields(demo, { updatedAt: 'x', updatedByEmail: SA, updatedByUid: 'u' }, { shareFocusPersonId: 'p_amit' });
assert(Object.keys(fields).sort().join(',') === 'format,payloadJson,revision,updatedAt,updatedByEmail,updatedByUid', 'guest document top-level keys stay exactly the fields the rules allow');
const back = SC.guestStateFromDoc(fields);
assert(back.shareFocusPersonId === 'p_amit' && back.centralPersonId === 'p_suresh', 'guest document round-trips the per-link id');
const payload = JSON.parse(fields.payloadJson);
assert(!/@example\.com/.test(JSON.stringify(payload)), 'guest payload still has no email addresses');
assert(payload.shareFocusPersonId === 'p_amit', 'shareFocusPersonId in the payload is only the person id');
assert(!('emails' in payload) && !('permissions' in payload) && !payload.superAdminEmail, 'guest payload does not add private allow-list escapes');

let preserved = null;
const fakeStore = {
  async loadGuestView() { return fields; },
  async publishGuestView(f) { preserved = f; }
};
await SC.publishGuestViewWithFocus(fakeStore, demo, { updatedAt: 'y', updatedByEmail: SA, updatedByUid: 'u' });
const preservedView = JSON.parse(preserved.payloadJson);
assert(preservedView.shareFocusPersonId === 'p_amit', 'a later guest republish keeps the stored per-link person when the caller does not pass one');
await SC.publishGuestViewWithFocus(fakeStore, demo, { updatedAt: 'y', updatedByEmail: SA, updatedByUid: 'u' }, { shareFocusPersonId: '' });
assert(JSON.parse(preserved.payloadJson).shareFocusPersonId === null, 'an explicit empty focus clears the published per-link person');

const tok = SC.generateShareToken();
assert(SC.buildShareUrl('https://demo.web.app/admin.html', tok, 'p_amit').endsWith('?t=' + tok + '&p=p_amit'), 'the generated share URL includes p= for the chosen person');

const root = path.join(DIST, '..');
const rulesCandidates = [path.join(root, 'templates', 'firestore.rules.template'), path.join(root, 'firestore.rules')].filter(fs.existsSync);
assert(rulesCandidates.length > 0, 'a firestore rules file or template is present');
const rules = rulesCandidates.map(f => fs.readFileSync(f, 'utf8')).join('\n');
assert(/shareConfig[\s\S]*?hasOnly\(\[[^\]]*centralPersonId/.test(rules) && /shareLinks[\s\S]*?hasOnly\(\[[^\]]*centralPersonId/.test(rules), 'firestore rules allow-list centralPersonId on shareConfig and shareLinks creates');
assert(/affectedKeys\(\)\.hasOnly\(\['active', 'focusPersonId', 'centralPersonId'\]\)/.test(rules), 'firestore rules allow updating centralPersonId on shareLinks');

const srcShare = fs.readFileSync(path.join(DIST, '..', 'src/share-core.js'), 'utf8');
const privateName = ['gole', 'gaonkar'].join('');
const privateOther = ['Mag', 're'].join('');
assert(!(new RegExp(privateName, 'i').test(srcShare) || new RegExp(privateOther, 'i').test(srcShare) || srcShare.includes('names-mr-' + 'private')), 'share-core stays free of private family-name literals and the private lexicon import');

// ---------------------------------------------------------------- pages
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
async function saveShot(page, name) {
  const dest = path.join(WORKSPACE_SHOTS, name);
  await page.screenshot({ path: dest, fullPage: false });
  keepScreenshot(dest, name);
  return dest;
}
const shots = [];

const installFakeStore = (hook) => {
  const F = window.__fake = { calls: [], config: null, guestExists: true, guestDoc: null, suggestions: [] };
  window[hook].setShareStore({
    async loadConfig() { F.calls.push(['loadConfig']); return F.config; },
    async rotate(a) { F.calls.push(['rotate', a]); F.config = { token: a.newToken, active: a.active, focusPersonId: a.focusPersonId || a.centralPersonId || '', centralPersonId: a.centralPersonId || a.focusPersonId || '' }; },
    async setActive(a) { F.calls.push(['setActive', a]); F.config = { ...F.config, active: a.active, focusPersonId: a.focusPersonId || a.centralPersonId || F.config?.focusPersonId || '', centralPersonId: a.centralPersonId || a.focusPersonId || F.config?.centralPersonId || '' }; },
    async setFocusPerson(a) { F.calls.push(['setFocusPerson', a]); F.config = { ...F.config, focusPersonId: a.focusPersonId || '', centralPersonId: a.centralPersonId || a.focusPersonId || '' }; },
    async publishGuestView(fields) { F.calls.push(['publish', fields]); F.guestExists = true; F.guestDoc = fields; },
    async guestViewExists() { return F.guestExists; },
    async loadGuestView() { return F.guestDoc; },
    async claimToken(uid, token) { F.calls.push(['claim', uid, token]); },
    async submitSuggestion(s) { F.calls.push(['submit', s]); return 'new-id'; },
    async listSuggestions() { return JSON.parse(JSON.stringify(F.suggestions)); },
    async reviewSuggestion(id, r) { F.calls.push(['review', id, r]); }
  });
};

{
  const page = await browser.newPage();
  page.on('pageerror', e => errs.push('admin: ' + String(e)));
  await page.setViewport({ width: 1280, height: 980, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/admin.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__ADMIN && typeof window.__ADMIN.installTestSession === 'function', { timeout: 20000 });
  await page.evaluate(installFakeStore, '__ADMIN');
  await page.evaluate((fx) => {
    window.__ADMIN.installTestSession({ email: 'owner@example.com', uid: 'uid-owner', state: fx });
    window.__ADMIN.setAdminTab('sharing');
  }, demo);
  await new Promise(r => setTimeout(r, 400));

  const emptyUi = await page.evaluate(() => {
    const wrap = document.getElementById('share-focus-wrap');
    const empty = document.getElementById('share-link-empty');
    const selected = document.getElementById('share-focus-selected')?.textContent || '';
    const clearHidden = document.getElementById('btn-share-focus-clear')?.classList.contains('hidden');
    return {
      pickerVisible: Boolean(wrap && wrap.offsetParent !== null),
      emptyVisible: Boolean(empty && !empty.classList.contains('hidden')),
      selected,
      clearHidden
    };
  });
  assert(emptyUi.pickerVisible && emptyUi.emptyVisible, 'the person picker is available before a share link is created');
  assert(/Default root/i.test(emptyUi.selected) && emptyUi.clearHidden, 'the picker defaults to no selection (the default root)');

  await page.click('#share-focus-search');
  await page.type('#share-focus-search', 'अमित', { delay: 40 });
  await new Promise(r => setTimeout(r, 250));
  const drop = await page.evaluate(() => {
    const list = document.getElementById('share-focus-list');
    const items = [...list.querySelectorAll('[data-share-focus-id]')].map(li => ({ id: li.getAttribute('data-share-focus-id'), text: li.textContent }));
    return { open: !list.classList.contains('hidden'), items, query: document.getElementById('share-focus-search').value };
  });
  assert(drop.open && drop.items.length === 1 && drop.items[0].id === 'p_amit' && /Amit Patil/.test(drop.items[0].text) && /अमित/.test(drop.items[0].text), 'searching in Marathi lists Amit Patil with both scripts');
  shots.push(await saveShot(page, 'share-picker-open.png'));

  await page.evaluate(() => {
    const li = document.querySelector('[data-share-focus-id="p_amit"]');
    li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  });
  await new Promise(r => setTimeout(r, 250));
  await page.click('#btn-share-create');
  await new Promise(r => setTimeout(r, 350));
  const created = await page.evaluate(() => {
    const cfg = window.__ADMIN.shareConfig();
    const pub = (window.__fake.calls.filter(c => c[0] === 'publish').pop() || [])[1];
    const view = pub && pub.payloadJson ? JSON.parse(pub.payloadJson) : {};
    const rot = (window.__fake.calls.filter(c => c[0] === 'rotate').pop() || [])[1];
    return {
      url: document.getElementById('share-link-url').value,
      hook: window.__ADMIN.currentShareUrl(),
      cfg,
      rot,
      selected: document.getElementById('share-focus-selected').textContent,
      clearHidden: document.getElementById('btn-share-focus-clear').classList.contains('hidden'),
      shareFocusPersonId: view.shareFocusPersonId,
      treeCentral: view.centralPersonId
    };
  });
  assert(created.cfg && created.cfg.token, 'creating the link stores a token');
  assert(created.url === `http://127.0.0.1:${PORT}/?t=${created.cfg.token}&p=p_amit` && created.hook === created.url, 'the generated link includes p=p_amit');
  assert(created.cfg.centralPersonId === 'p_amit' && created.cfg.focusPersonId === 'p_amit', 'the share config stores centralPersonId (and keeps focusPersonId in sync)');
  assert(created.rot && created.rot.centralPersonId === 'p_amit' && created.rot.focusPersonId === 'p_amit', 'rotate writes both centralPersonId and focusPersonId');
  assert(/Amit Patil/.test(created.selected) && !created.clearHidden, 'the card shows the chosen name and a clear button');
  assert(created.shareFocusPersonId === 'p_amit' && created.treeCentral === 'p_suresh', 'the published guest doc serves the per-link id and keeps the tree default');
  shots.push(await saveShot(page, 'share-picker-link.png'));
  await page.close();
}

{
  const page = await browser.newPage();
  page.on('pageerror', e => errs.push('tree: ' + String(e)));
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  // Arrive with no t= and no p= — the case after a messenger strips query params.
  await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__TREE && window.__TREE.setShareStore, { timeout: 15000 });
  await page.evaluate(installFakeStore, '__TREE');

  const guestDoc = SC.buildGuestDocFields(demo, { updatedAt: 'x', updatedByEmail: SA, updatedByUid: 'u' }, { shareFocusPersonId: 'p_amit' });
  const landed = await page.evaluate(async (doc) => {
    const T = window.__TREE;
    T.setSessionShareFocusId('');
    history.replaceState(null, '', location.pathname + '?test=1');
    window.__fake.guestDoc = doc;
    T.loadGuest(doc, { uid: 'anon-1' });
    await new Promise(r => setTimeout(r, 400));
    T.openInspector('p_amit');
    await new Promise(r => setTimeout(r, 350));
    const st = T.getState();
    return {
      href: location.href,
      central: st.centralPersonId,
      selected: st.selectedPersonId,
      view: T.viewRootPersonId(),
      stored: st.shareFocusPersonId,
      session: T.sessionShareFocusId(),
      title: document.getElementById('inspector-person-name')?.textContent || '',
      banner: (document.getElementById('guest-banner')?.textContent || document.body.innerText || '').slice(0, 400)
    };
  }, guestDoc);
  assert(!/[?&]p=/.test(landed.href) && !/[?&]t=/.test(landed.href.replace(/[?&]test=1/, '')), 'the guest page URL has no p= and no t= (params stripped)');
  assert(landed.stored === 'p_amit' && landed.session === '', 'the stored guest-doc id is used because there is no URL or session focus');
  assert(landed.central === 'p_amit' && landed.selected === 'p_amit' && landed.view === 'p_amit', 'a guest with stripped URL params lands on the per-link central person');
  assert(/Amit/i.test(landed.title), 'the guest inspector is open on Amit Patil');
  shots.push(await saveShot(page, 'share-picker-guest.png'));

  const urlWins = await page.evaluate(async (doc) => {
    const T = window.__TREE;
    T.setSessionShareFocusId('p_meera');
    T.loadGuest(doc, { uid: 'anon-1' });
    const st = T.getState();
    return { view: T.viewRootPersonId(), selected: st.selectedPersonId };
  }, guestDoc);
  assert(urlWins.view === 'p_meera' && urlWins.selected === 'p_meera', 'an explicit URL/session person wins over the stored central person');

  const missing = await page.evaluate(async () => {
    const T = window.__TREE;
    T.setSessionShareFocusId('');
    const doc = window.__fake.guestDoc;
    const view = JSON.parse(doc.payloadJson);
    view.shareFocusPersonId = 'nobody';
    const broken = { ...doc, payloadJson: JSON.stringify(view) };
    T.loadGuest(broken, { uid: 'anon-1' });
    const st = T.getState();
    return { view: T.viewRootPersonId(), central: st.centralPersonId, stored: st.shareFocusPersonId };
  });
  assert(missing.stored === 'nobody' || missing.stored === null || missing.stored === '', 'a deleted stored id is kept only as the raw value or cleared');
  assert(missing.view === 'p_suresh' && missing.central === 'p_suresh', 'a deleted per-link person falls back to the tree default root');

  const noStored = await page.evaluate(async (doc) => {
    const T = window.__TREE;
    T.setSessionShareFocusId('');
    T.loadGuest(doc, { uid: 'anon-1' });
    const st = T.getState();
    return { view: T.viewRootPersonId(), selected: st.selectedPersonId, stored: st.shareFocusPersonId };
  }, SC.buildGuestDocFields(demo, { updatedAt: 'x', updatedByEmail: SA, updatedByUid: 'u' }));
  assert(!noStored.stored && noStored.view === 'p_suresh', 'with no URL param and no stored id, the guest lands on the default root');

  await page.close();
}

await browser.close();
server.close();
assert(errs.length === 0, 'no page errors (' + errs.join(' | ') + ')');
console.log('screenshots: ' + shots.join(', '));
if (failed.length) { console.log(`\n${failed.length} failed`); process.exit(1); }
console.log('\nall ok');

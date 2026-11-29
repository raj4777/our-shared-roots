// Suggest New Relative, Suggest Delete, and share-link focus person.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from './lib/puppeteer.mjs';
import { DIST, screenshotOutDir, keepScreenshot } from './app-source.mjs';
import * as SC from '../src/share-core.js';

const OUT = screenshotOutDir();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

const SA = 'owner@example.com', ADMIN = 'admin@example.com';
const fixture = {
  tree: { id: 'demo', title: 'Demo Family', revision: 4, centralPersonId: 'p1' },
  superAdminEmail: SA,
  persons: {
    gp: { id: 'gp', given: 'Victor', surname: 'Example', sex: 'M', livingStatus: 'deceased', village: 'Oldtown', bio: 'Grandpa notes', notes: 'private note', emails: ['victor@example.com'],
      events: [{ id: 'e1', type: 'BIRT', date: '1920', place: 'Oldtown' }, { id: 'e2', type: 'DEAT', date: '1999', place: 'Newtown' }] },
    gm: { id: 'gm', given: 'Rosa', surname: 'Example', altName: 'Sample', sex: 'F', livingStatus: 'deceased', emails: [], events: [{ id: 'e3', type: 'BIRT', date: '1925', place: 'Hilltown' }, { id: 'e4', type: 'DEAT', date: '2005', place: 'Newtown' }] },
    p1: { id: 'p1', given: 'Alex', surname: 'Example', nickname: 'Al', sex: 'M', livingStatus: 'living', emails: ['alex@example.com'],
      events: [{ id: 'e5', type: 'BIRT', date: '4 Jul 1977', place: 'Testville' }] },
    p2: { id: 'p2', given: 'Sam', surname: 'Example', sex: 'F', livingStatus: 'living', emails: [], events: [{ id: 'e6', type: 'BIRT', date: '1980', place: 'Seaside' }] },
    k1: { id: 'k1', given: 'Jamie', surname: 'Example', sex: 'F', emails: [], events: [{ id: 'e7', type: 'BIRT', date: '2010', place: 'Seaside' }] }
  },
  families: {
    f0: { id: 'f0', partner1Id: 'gp', partner2Id: 'gm', status: 'married', marriageDate: '1945', marriagePlace: 'Oldtown', children: [{ personId: 'p1', linkage: 'biological' }] },
    f1: { id: 'f1', partner1Id: 'p1', partner2Id: 'p2', status: 'married', marriageDate: '2005', marriagePlace: 'Seaside', children: [{ personId: 'k1', linkage: 'biological' }] }
  },
  accessControl: { permissions: [{ id: 'perm_super_admin', email: SA, role: 'super_admin' }, { id: 'a', email: ADMIN, role: 'admin' }], auditLog: [] },
  changeEvents: [],
  changeSequence: 1
};

// ---------------------------------------------------------------- unit: URL focus + new suggestion actions
const tok = SC.generateShareToken();
assert(SC.buildShareUrl('https://demo.web.app/admin.html#sharing', tok, 'gp') === 'https://demo.web.app/?t=' + tok + '&p=gp', 'share URL uses ?t= and optional p= for the focus person');
assert(SC.buildShareUrl('https://demo.web.app/', tok, '') === 'https://demo.web.app/?t=' + tok, 'a share URL with no focus person has no p=');
assert(SC.readShareFocusFromUrl('https://demo.web.app/?t=' + tok + '&p=gp') === 'gp', 'p= is read from the URL when well formed');
assert(SC.readShareFocusFromUrl('https://demo.web.app/?p=not a id') === '', 'a malformed focus id is ignored');
const stripped = SC.stripShareTokenFromUrl('https://demo.web.app/?t=' + tok + '&p=gp');
assert(stripped.includes('p=gp') && !stripped.includes('t='), 'stripping the token leaves p= in the address');
assert(SC.isWellFormedPersonId('gp') && SC.isWellFormedPersonId('p_abc-1') && !SC.isWellFormedPersonId('') && !SC.isWellFormedPersonId('x'.repeat(101)), 'person ids for p= are checked');
assert(SC.resolveShareFocusPersonId(fixture.persons, 'gp', 'p1') === 'gp', 'a focus person in the tree is used');
assert(SC.resolveShareFocusPersonId(fixture.persons, 'missing', 'p1') === 'p1', 'a missing focus person falls back to the default root');
assert(SC.resolveShareFocusPersonId(SC.redactStateForGuest(fixture).persons, 'gp', 'p1') === 'gp', 'a deceased ancestor remains in the redacted guest copy and can be the focus');
assert(SC.personShareLabel(fixture.persons.gp) === 'Victor Example (1920)', 'share dropdown labels include the birth year');
assert(SC.filterPeopleForShare(fixture.persons, 'Victor').map(r => r.id).join() === 'gp', 'the share person list is searchable by name');
assert(SC.filterPeopleForShare(fixture.persons, '1925').map(r => r.id).join() === 'gm', 'the share person list is searchable by birth year');

const createSug = SC.buildSuggestion({ personId: 'p1', action: 'create', relation: 'child', proposedPerson: { given: '  Ria  ', sex: 'F', livingStatus: 'living' }, note: ' our daughter ', email: 'Cousin@Example.com', uid: 'u1' });
assert(createSug.action === 'create' && createSug.relation === 'child' && createSug.proposedPerson.given === 'Ria' && createSug.newValue === 'Child Ria' && createSug.status === 'pending', 'create suggestion includes action, relation and proposedPerson');
assert(SC.validateSuggestion(createSug) === '', 'a complete create suggestion validates');
assert(SC.validateSuggestion({ ...createSug, relation: '' }) !== '' && SC.validateSuggestion({ ...createSug, proposedPerson: { given: '', surname: '' } }) !== '', 'create needs a relation and a first or last name');
const delSug = SC.buildSuggestion({ personId: 'p2', action: 'delete', note: 'Entered twice.', email: 'cousin@example.com', uid: 'u1' });
assert(delSug.action === 'delete' && SC.validateSuggestion(delSug) === '', 'a delete suggestion with a reason validates');
assert(SC.validateSuggestion({ ...delSug, note: '' }) !== '', 'delete requires a reason');
const noteSug = SC.buildSuggestion({ personId: 'p1', action: 'note', newValue: 'Please check the village.', email: 'cousin@example.com', uid: 'u1' });
assert(noteSug.action === 'note' && noteSug.field === 'other' && SC.validateSuggestion(noteSug) === '', 'a free-text note is accepted');
assert(SC.suggestionAction({ field: 'other' }) === 'note' && SC.suggestionAction({ field: 'given' }) === 'update', 'older suggestions without action still read as note or update');

{
  const st = JSON.parse(JSON.stringify(fixture));
  const r = SC.applyCreateRelativeToState(st, createSug, { idFactory: p => p + '_n' });
  assert(r.ok && st.persons.p_n.given === 'Ria' && st.persons.p_n.surname === 'Example' && st.families.f1.children.some(c => c.personId === 'p_n'), 'approving a child adds them to the family and prefills the father\'s surname');
  const kept = SC.applyNamePrefill(st.persons.p1, 'spouse', { given: 'Meera', surname: 'Patel', sex: 'F' }, st);
  assert(kept.surname === 'Patel', 'a surname the contributor typed is kept (prefill only)');
  const pre = SC.applyNamePrefill(st.persons.p1, 'spouse', { given: 'Meera', surname: '', sex: 'F' }, st);
  assert(pre.surname === 'Example', 'an empty spouse surname is prefilled from the approved married-surname rule');
  const sib = SC.applyCreateRelativeToState(JSON.parse(JSON.stringify({ persons: { a: { id: 'a', given: 'Alex', surname: 'Example', sex: 'M' } }, families: {} })), { personId: 'a', relation: 'sibling', proposedPerson: { given: 'Pat', sex: 'M' } }, { idFactory: p => p + '_s' });
  assert(sib.ok, 'a sibling with no parents gets a placeholder parent, matching the editor');
  const impact = SC.describeDeleteImpact(st, 'p1');
  assert(!impact.refuse && impact.partners.includes('p2') && impact.children.includes('k1'), 'delete impact lists partners and children that would be detached');
  const last = SC.describeDeleteImpact({ persons: { x: { id: 'x', given: 'Solo' } }, families: {} }, 'x');
  assert(last.refuse, 'the last person in the tree cannot be removed');
  const gone = SC.describeDeleteImpact(st, 'nobody');
  assert(gone.refuse, 'a missing person cannot be deleted');
  const beforeKids = (st.families.f1.children || []).length;
  const d = SC.applyPersonDeletion(st, 'p2');
  assert(d.ok && !st.persons.p2 && (st.families.f1.partner1Id === 'p1' || st.families.f1.partner2Id === 'p1') && !st.families.f1.partner1Id !== !st.families.f1.partner2Id, 'delete detaches the partner slot and leaves the rest of the family');
  assert(st.families.f1.children.length === beforeKids, 'children stay in the tree after a partner is removed');
}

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
const shot = async (page, name) => { const p = path.join(OUT, name); await page.screenshot({ path: p, fullPage: false }); keepScreenshot(p, name); return p; };
const shots = [];

const installFakeStore = (hook) => {
  const F = window.__fake = { calls: [], config: null, guestExists: true, guestDoc: null, suggestions: [], denyClaim: false, noGuestDoc: false };
  window[hook].setShareStore({
    async loadConfig() { F.calls.push(['loadConfig']); return F.config; },
    async rotate(a) { F.calls.push(['rotate', a]); F.config = { token: a.newToken, active: a.active, focusPersonId: a.focusPersonId || '' }; },
    async setActive(a) { F.calls.push(['setActive', a]); F.config = { ...F.config, active: a.active, focusPersonId: a.focusPersonId || F.config?.focusPersonId || '' }; },
    async setFocusPerson(a) { F.calls.push(['setFocusPerson', a]); F.config = { ...F.config, focusPersonId: a.focusPersonId || '' }; },
    async publishGuestView(fields) { F.calls.push(['publish', fields]); F.guestExists = true; },
    async guestViewExists() { return F.guestExists; },
    async claimToken(uid, token) { F.calls.push(['claim', uid, token]); if (F.denyClaim) { const e = new Error('Missing or insufficient permissions.'); e.code = 'permission-denied'; throw e; } },
    async loadGuestView() { return F.noGuestDoc ? null : F.guestDoc; },
    async submitSuggestion(s) { F.calls.push(['submit', s]); return 'new-id'; },
    async listSuggestions() { return JSON.parse(JSON.stringify(F.suggestions)); },
    async reviewSuggestion(id, r) { F.calls.push(['review', id, r]); }
  });
};

{
  const page = await browser.newPage();
  page.on('pageerror', e => errs.push('tree: ' + String(e)));
  await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1&p=gp`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__TREE && window.__TREE.setShareStore, { timeout: 15000 });
  await page.evaluate(installFakeStore, '__TREE');

  const guestDoc = SC.buildGuestDocFields(fixture, { updatedAt: 'x', updatedByEmail: ADMIN, updatedByUid: 'u' });
  const focused = await page.evaluate(async (doc) => {
    const T = window.__TREE;
    T.setSessionShareFocusId('gp');
    window.__fake.guestDoc = doc;
    await T.enterGuestView({ uid: 'anon-1' }, 'y'.repeat(43));
    await new Promise(r => setTimeout(r, 350));
    T.openInspector('gp');
    await new Promise(r => setTimeout(r, 350));
    const st = T.getState();
    return { central: st.centralPersonId, selected: st.selectedPersonId, view: T.viewRootPersonId(), focus: T.sessionShareFocusId(), title: document.getElementById('inspector-person-name')?.textContent || '' };
  }, guestDoc);
  assert(focused.central === 'gp' && focused.selected === 'gp' && focused.view === 'gp' && focused.focus === 'gp', 'guest view with p=gp centers on the chosen ancestor');
  assert(/Victor/i.test(focused.title), 'the guest inspector is open on Victor');
  shots.push(await shot(page, 'bot15-guest-focus-victor.png'));

  const missing = await page.evaluate(async (doc) => {
    const T = window.__TREE;
    T.setSessionShareFocusId('nobody');
    await T.enterGuestView({ uid: 'anon-1' }, 'y'.repeat(43));
    const st = T.getState();
    return { central: st.centralPersonId, view: T.viewRootPersonId(), inTree: Boolean(st.persons.nobody) };
  }, guestDoc);
  assert(missing.central && missing.central !== 'nobody' && missing.view === missing.central && !missing.inTree, 'a missing focus person falls back to the default root');

  const signedIn = await page.evaluate((fx) => {
    const T = window.__TREE;
    T.setSessionShareFocusId('gp');
    T.load(fx);
    return { central: T.getState().centralPersonId, view: T.viewRootPersonId(), focus: T.sessionShareFocusId(), persons: Object.keys(T.getState().persons).length };
  }, fixture);
  assert(signedIn.view === 'gp' && signedIn.focus === 'gp', 'a signed-in member opening a focused link also centers on that person');
  assert(signedIn.central !== undefined, 'the persisted central person is not required to become the focus');

  // Suggest New Relative / Suggest Delete (Google contributor in the guest view)
  const rel = await page.evaluate(async (doc) => {
    const T = window.__TREE;
    T.setSessionShareFocusId('');
    T.loadGuest(doc, { email: 'cousin@example.com', uid: 'anon-1' });
    T.getState().selectedPersonId = 'p1'; T.getUi().inspectorOpen = true; T.renderAll();
    const vis = id => { const el = document.getElementById(id); return Boolean(el && !el.classList.contains('hidden') && el.offsetWidth > 0); };
    T.openSuggestNewRelative('p1');
    const relation = document.getElementById('suggest-rel-relation');
    relation.value = 'child'; relation.dispatchEvent(new Event('change'));
    document.getElementById('suggest-rel-given').value = 'Ria';
    document.getElementById('suggest-rel-sex').value = 'F';
    document.getElementById('suggest-rel-sex').dispatchEvent(new Event('change'));
    const prefill = document.getElementById('suggest-rel-surname').value;
    const preNote = document.getElementById('suggest-rel-prefill-note').textContent;
    document.getElementById('suggest-rel-note').value = 'Our daughter.';
    return {
      form: vis('suggest-rel-form') && vis('modal-suggest-relative'),
      from: document.getElementById('suggest-rel-from').textContent,
      prefill, preNote, title: document.getElementById('suggest-rel-title').textContent,
      of: document.getElementById('suggest-rel-person').textContent,
      buttons: vis('insp-suggest-actions') && vis('btn-insp-suggest-relative') && vis('btn-insp-suggest-delete')
    };
  }, guestDoc);
  assert(rel.form && rel.buttons && /Sent as cousin@example.com/.test(rel.from), 'signed-in contributor sees the Suggest New Relative form');
  assert(rel.prefill === 'Example' && /prefilled/i.test(rel.preNote) && /Alex/.test(rel.of), 'the child surname is prefilled from the father and is shown as overridable');
  shots.push(await shot(page, 'bot15-suggest-new-relative.png'));
  const sentRel = await page.evaluate(async () => {
    document.getElementById('suggest-rel-surname').value = 'Patel'; // overridable
    const r = await window.__TREE.submitSuggestNewRelative();
    const call = window.__fake.calls.filter(c => c[0] === 'submit').pop();
    return { ok: r.ok, s: call && call[1], closed: document.getElementById('modal-suggest-relative').classList.contains('hidden') };
  });
  assert(sentRel.ok && sentRel.closed && sentRel.s.action === 'create' && sentRel.s.relation === 'child' && sentRel.s.proposedPerson.given === 'Ria' && sentRel.s.proposedPerson.surname === 'Patel' && sentRel.s.email === 'cousin@example.com' && sentRel.s.status === 'pending', 'create suggestion is sent with the typed (overridden) surname');

  const delForm = await page.evaluate(() => {
    window.__TREE.openSuggestDelete('p2');
    const vis = id => { const el = document.getElementById(id); return Boolean(el && !el.classList.contains('hidden') && (id.startsWith('modal') || el.offsetWidth > 0)); };
    return { open: vis('modal-suggest-delete') && vis('suggest-del-form'), title: document.getElementById('suggest-del-title').textContent, who: document.getElementById('suggest-del-person').textContent };
  });
  assert(delForm.open && /Suggest Delete/.test(delForm.title) && /Sam/.test(delForm.who), 'Suggest Delete form names the person');
  shots.push(await shot(page, 'bot15-suggest-delete.png'));
  const delEmpty = await page.evaluate(async () => (await window.__TREE.submitSuggestDelete()).ok);
  assert(delEmpty === false && !(await page.evaluate(() => window.__fake.calls.some(c => c[0] === 'submit' && c[1] && c[1].action === 'delete'))), 'delete without a reason is not sent');
  const sentDel = await page.evaluate(async () => {
    document.getElementById('suggest-del-note').value = 'This was entered twice.';
    const r = await window.__TREE.submitSuggestDelete();
    const call = window.__fake.calls.filter(c => c[0] === 'submit' && c[1] && c[1].action === 'delete').pop();
    return { ok: r.ok, s: call && call[1], closed: document.getElementById('modal-suggest-delete').classList.contains('hidden') };
  });
  assert(sentDel.ok && sentDel.closed && sentDel.s.action === 'delete' && sentDel.s.personId === 'p2' && sentDel.s.note === 'This was entered twice.', 'delete suggestion is sent with the required reason');
  await page.close();
}

{
  const page = await browser.newPage();
  page.on('pageerror', e => errs.push('admin: ' + String(e)));
  await page.setViewport({ width: 1280, height: 980, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/admin.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__ADMIN && typeof window.__ADMIN.installTestSession === 'function', { timeout: 20000 });
  await page.evaluate(installFakeStore, '__ADMIN');
  await page.evaluate((fx) => {
    window.__writes = [];
    window.__ADMIN.setTestWrite(async (m, l) => { window.__writes.push({ m: JSON.parse(JSON.stringify(m)), l: JSON.parse(JSON.stringify(l)) }); return { ok: true }; });
    window.__fake.suggestions = [
      { id: 's-up', personId: 'gp', action: 'update', field: 'birthPlace', oldValue: 'Oldtown', newValue: 'Old Harbor', note: 'Certificate.', email: 'cousin@example.com', uid: 'g1', status: 'pending', relation: '', proposedPerson: {} },
      { id: 's-create', personId: 'p1', action: 'create', field: 'other', oldValue: '', newValue: 'Child Ria', note: 'Our daughter.', email: 'cousin@example.com', uid: 'g1', status: 'pending', relation: 'child', proposedPerson: { given: 'Ria', surname: '', sex: 'F', livingStatus: 'living' } },
      { id: 's-del', personId: 'p2', action: 'delete', field: 'other', oldValue: '', newValue: 'Remove from the tree', note: 'Entered twice.', email: 'cousin@example.com', uid: 'g1', status: 'pending', relation: '', proposedPerson: {} },
      { id: 's-note', personId: 'p1', action: 'note', field: 'other', oldValue: '', newValue: 'Please add a village note.', note: '', email: 'alex@example.com', uid: 'g2', status: 'pending', relation: '', proposedPerson: {} }
    ];
    window.__ADMIN.installTestSession({ email: 'owner@example.com', uid: 'uid-owner', state: fx });
    window.__ADMIN.setAdminTab('sharing');
  }, fixture);
  await new Promise(r => setTimeout(r, 400));
  await page.click('#btn-share-create');
  await new Promise(r => setTimeout(r, 300));
  const created = await page.evaluate(() => ({ url: window.__ADMIN.currentShareUrl(), token: window.__ADMIN.shareConfig().token }));
  assert(created.url === `http://127.0.0.1:${PORT}/?t=${created.token}` && !created.url.includes('p='), 'a new share link has no focus person until one is chosen');

  await page.evaluate(() => window.__ADMIN.openShareFocusList('Vic'));
  await new Promise(r => setTimeout(r, 200));
  const drop = await page.evaluate(() => {
    const list = document.getElementById('share-focus-list');
    const items = [...list.querySelectorAll('[data-share-focus-id]')].map(li => ({ id: li.getAttribute('data-share-focus-id'), text: li.textContent }));
    return { open: !list.classList.contains('hidden'), items, expanded: document.getElementById('share-focus-search').getAttribute('aria-expanded') };
  });
  assert(drop.open && drop.expanded === 'true' && drop.items.some(i => i.id === 'gp' && /Victor Example \(1920\)/.test(i.text)), 'share link dropdown lists the person with their birth year');
  shots.push(await shot(page, 'bot15-admin-share-focus.png'));
  await page.evaluate(() => {
    const li = document.querySelector('[data-share-focus-id="gp"]');
    li.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  });
  await new Promise(r => setTimeout(r, 350));
  const focusedLink = await page.evaluate(() => {
    const call = window.__fake.calls.filter(c => c[0] === 'setFocusPerson').pop();
    return { url: document.getElementById('share-link-url').value, hook: window.__ADMIN.currentShareUrl(), cfg: window.__ADMIN.shareConfig(), call: call && call[1], selected: document.getElementById('share-focus-selected').textContent };
  });
  assert(focusedLink.url === `http://127.0.0.1:${PORT}/?t=${created.token}&p=gp` && focusedLink.hook === focusedLink.url, 'the displayed and copied URL includes p= of the chosen person');
  assert(focusedLink.cfg.focusPersonId === 'gp' && focusedLink.call && focusedLink.call.focusPersonId === 'gp', 'the chosen focus is stored on the share config so the dropdown remembers it');
  assert(/Victor Example \(1920\)/.test(focusedLink.selected), 'the Share link card shows who the link is centered on');

  const listed = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('#suggestions-list [data-suggestion-id]')].map(el => ({ id: el.getAttribute('data-suggestion-id'), action: el.getAttribute('data-suggestion-action'), text: el.innerText }));
    return { cards, pending: document.getElementById('suggestions-pending-count').textContent };
  });
  const byId = Object.fromEntries(listed.cards.map(c => [c.id, c]));
  assert(listed.pending === '4' && byId['s-up']?.action === 'update' && byId['s-create']?.action === 'create' && byId['s-del']?.action === 'delete' && byId['s-note']?.action === 'note', 'the admin list shows update, create, delete and note suggestions');
  assert(/New child/i.test(byId['s-create'].text) && /Ria/.test(byId['s-create'].text) && /Remove person/i.test(byId['s-del'].text) && /Entered twice/.test(byId['s-del'].text), 'create and delete suggestions are labelled clearly');
  shots.push(await shot(page, 'bot15-admin-suggestions.png'));

  const apprCreate = await page.evaluate(async () => {
    const r = await window.__ADMIN.approveSuggestion('s-create');
    const w = window.__writes[window.__writes.length - 1];
    const st = JSON.parse(w.m.payloadJson);
    const log = JSON.parse(w.l.changeLogJson);
    const ev = (log.changeEvents || []).find(e => /Approved suggestion/.test(e.summary || ''));
    const child = Object.values(st.persons).find(p => p.given === 'Ria');
    const fam = st.families.f1;
    return { ok: r.ok, surname: child && child.surname, linked: child && fam.children.some(c => c.personId === child.id), summary: ev && ev.summary, writes: window.__writes.length };
  });
  assert(apprCreate.ok && apprCreate.surname === 'Example' && apprCreate.linked, 'approve create adds the person and relationship, prefilling the father\'s surname when the suggestion left it blank');
  assert(/Approved suggestion from cousin@example.com/.test(apprCreate.summary), 'approve create is recorded in the change log');

  const needsConfirm = await page.evaluate(async () => {
    const r = await window.__ADMIN.approveSuggestion('s-del');
    return { needs: r.needsConfirm === true, open: !document.getElementById('modal-admin-confirm').classList.contains('hidden'), desc: document.getElementById('confirm-modal-desc').textContent, writes: window.__writes.length };
  });
  assert(needsConfirm.needs && needsConfirm.open && /detach/.test(needsConfirm.desc) && needsConfirm.writes === apprCreate.writes, 'approve delete asks for confirmation and lists links that would be detached, without writing yet');
  const apprDel = await page.evaluate(async () => {
    const r = await window.__ADMIN.approveSuggestion('s-del', { confirmed: true });
    const w = window.__writes[window.__writes.length - 1];
    const st = JSON.parse(w.m.payloadJson);
    const log = JSON.parse(w.l.changeLogJson);
    const ev = (log.changeEvents || []).reverse().find(e => /Approved suggestion/.test(e.summary || '') && /removed/i.test(e.summary || ''));
    const rv = window.__fake.calls.filter(c => c[0] === 'review' && c[1] === 's-del').pop();
    return { ok: r.ok, gone: !st.persons.p2, partnerLeft: st.families.f1.partner1Id === 'p1' || st.families.f1.partner2Id === 'p1', jamie: Boolean(st.persons.k1), summary: ev && ev.summary, stamp: rv && rv[2] };
  });
  assert(apprDel.ok && apprDel.gone && apprDel.partnerLeft && apprDel.jamie, 'confirmed delete removes the person, detaches links, and keeps the rest of the family');
  assert(/removed Sam/.test(apprDel.summary) && apprDel.stamp && apprDel.stamp.status === 'approved' && apprDel.stamp.email === 'owner@example.com', 'delete approval is stamped and logged');

  const refused = await page.evaluate(async () => {
    const only = { tree: { id: 'demo', title: 'Solo', revision: 1 }, superAdminEmail: 'owner@example.com', persons: { x: { id: 'x', given: 'Solo', surname: 'Example' } }, families: {}, accessControl: { permissions: [{ email: 'owner@example.com', role: 'super_admin' }], auditLog: [] }, changeEvents: [] };
    window.__ADMIN.installTestSession({ email: 'owner@example.com', uid: 'uid-owner', state: only });
    window.__fake.suggestions = [{ id: 's-last', personId: 'x', action: 'delete', field: 'other', oldValue: '', newValue: 'Remove from the tree', note: 'Cleanup', email: 'cousin@example.com', uid: 'g1', status: 'pending', relation: '', proposedPerson: {} }];
    window.__ADMIN.setAdminTab('sharing');
    await window.__ADMIN.refreshSharingTab();
    const before = window.__writes.length;
    const r = await window.__ADMIN.approveSuggestion('s-last');
    return { refuse: r.refuse === true, writes: window.__writes.length - before, still: Boolean(window.__ADMIN.getState().persons.x) };
  });
  assert(refused.refuse && refused.writes === 0 && refused.still, 'approve delete refuses to remove the only person in the tree');
  await page.close();
}

await browser.close();
server.close();
assert(errs.length === 0, 'no page errors (' + errs.join(' | ') + ')');
console.log('screenshots: ' + shots.join(', '));
if (failed.length) { console.log(`\n${failed.length} failed`); process.exit(1); }
console.log('\nall ok');

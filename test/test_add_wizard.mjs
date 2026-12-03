// Add-person wizard (Male / Female / Unknown first, then one step at a time)
// and the click-to-edit sections of the side-panel Edit tab. Demo data only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST } from './app-source.mjs';
import * as W from '../src/edit-wizard.js';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png'
};
const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

// ---- Pure helpers (src/edit-wizard.js) ---------------------------------
{
  const wiz = W.createWizardState('a', 'child', { surname: 'Patil' });
  assert(JSON.stringify(W.visibleSteps(wiz)) === JSON.stringify([{ step: 'sex', mode: 'active' }]), 'wizard starts with only the sex step');
  W.completeStep(wiz, 'name', 'filled');
  assert(!wiz.status.name, 'a step without a value cannot be marked filled');
  wiz.values.sex = 'F';
  W.completeStep(wiz, 'sex', 'filled');
  assert(W.visibleSteps(wiz).map((s) => s.step + ':' + s.mode).join(',') === 'sex:done,name:active', 'filling sex reveals only the name step');
  assert(!W.canSaveWizard(wiz), 'Save stays off until a first name exists');
  wiz.values.given = 'Asha';
  assert(W.canSaveWizard(wiz), 'Save is allowed as soon as a first name exists');
  W.completeStep(wiz, 'name', 'filled');
  W.completeStep(wiz, 'living', 'skipped');
  assert(wiz.values.livingStatus === 'unknown', 'skipping living status with nothing chosen keeps it Unknown');
  W.reopenStep(wiz, 'sex');
  assert(W.visibleSteps(wiz).map((s) => s.step + ':' + s.mode).join(',') === 'sex:active,name:done,living:done', 're-opening an earlier step keeps later chips');
  W.completeStep(wiz, 'sex', 'filled');
  assert(wiz.active === 'dates', 'finishing the re-opened step returns to the next open step');
  assert(W.wizardStepSummary('name', wiz, 'en') === 'Asha Patil', 'name chip summary is plain text');
  assert(W.wizardStepSummary('living', wiz, 'mr') === 'अज्ञात', 'skipped living status reads Unknown (mr: अज्ञात), which is what is saved');
  const w2 = W.createWizardState('a', 'child', {});
  W.completeStep(w2, 'sex', 'skipped');
  assert(W.wizardStepSummary('sex', w2, 'mr') === 'वगळले' && w2.status.sex === 'skipped', 'a skipped step with no value reads Skipped (mr: वगळले)');
  assert(W.impliedSexForRelation('spouse', { sex: 'F' }, {}) === 'M' && W.impliedSexForRelation('child', {}, {}) === '', 'spouse implies the opposite sex, child implies nothing');
  const st = { persons: { m: { id: 'm', sex: 'F' } }, families: { f: { id: 'f', partner1Id: 'm', partner2Id: null, children: [{ personId: 'k' }] } } };
  assert(W.impliedSexForRelation('parent', { id: 'k' }, st) === 'M' && W.impliedSexForRelation('parent', { id: 'z' }, st) === 'M', 'a second parent next to a mother defaults to Male; a first parent to Male');
  const s = W.sectionSummary('birth', { events: [{ type: 'BIRT', date: '12 Mar 1950', place: 'Pune' }] }, 'en', {});
  assert(s.text === 'Born 12 Mar 1950, Pune' && !s.empty, 'birth section summary reads “Born 12 Mar 1950, Pune”');
  const e = W.sectionSummary('contact', {}, 'mr', {});
  assert(e.empty && e.text === 'ईमेल पत्ता जोडा', 'empty sections show an “Add …” prompt (mr)');
  assert(W.sectionSummary('identity', { given: 'Ravi', surname: 'Patil', sex: 'M', livingStatus: 'living' }, 'en').text === 'Ravi Patil · Male · Living', 'identity summary reads “Ravi Patil · Male · Living”');
}

const fixture = {
  tree: { title: 'Wizard demo', id: 'demo', revision: 1 },
  centralPersonId: 'p_ravi',
  persons: {
    p_ravi: { id: 'p_ravi', given: 'Ravi', surname: 'Patil', sex: 'M', livingStatus: 'living',
      events: [{ id: 'evb1', type: 'BIRT', date: '12 Mar 1950', place: 'Pune' }] },
    p_lila: { id: 'p_lila', given: 'Lila', surname: 'Patil', altName: 'Brook', sex: 'F', livingStatus: 'living', events: [] },
    p_dev: { id: 'p_dev', given: 'Dev', surname: 'Patil', sex: 'M', livingStatus: 'living', events: [] }
  },
  families: {
    f1: { id: 'f1', partner1Id: 'p_ravi', partner2Id: 'p_lila', status: 'married', marriageDate: '', marriagePlace: '', children: [{ personId: 'p_dev', linkage: 'biological' }] }
  },
  accessControl: { permissions: [] },
  changeEvents: [],
  changeSequence: 0,
  superAdminEmail: 'sa@example.com'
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
await new Promise(r => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => window.__TREE, { timeout: 15000 });
await page.evaluate(() => window.__TREE.setUiLanguage('en'));
const settle = (ms = 120) => new Promise(r => setTimeout(r, ms));

async function load() {
  await page.evaluate((state) => {
    const T = window.__TREE;
    T.closeQuickEditModal?.();
    T.load(state);
    T.setTestWrite?.(() => ({ ok: true }));
    T.getUi().editSections = {};
  }, fixture);
  await settle();
}
const steps = () => page.evaluate(() => [...document.querySelectorAll('#form-add-wizard [data-wizard-step]')]
  .map(li => li.getAttribute('data-wizard-step') + ':' + li.getAttribute('data-step-state')).join(','));
const click = (sel) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) return false; el.click(); return true; }, sel);

// ---- 1. Add a child: order, reveal, Skip, chips, Save ---------------------
await load();
await page.evaluate(() => window.__TREE.openAddWizard('p_ravi', 'child'));
await settle(250);
const first = await page.evaluate(() => {
  const ui = window.__TREE.getUi();
  const choices = [...document.querySelectorAll('[data-wz-sex]')];
  return {
    tab: ui.inspectorTab, open: ui.inspectorOpen,
    labels: choices.map(b => b.textContent.trim()),
    heights: choices.map(b => Math.round(b.getBoundingClientRect().height)),
    roles: choices.map(b => b.getAttribute('role') + '/' + b.getAttribute('aria-checked')),
    skip: !!document.querySelector('[data-wz-skip="sex"]'),
    saveDisabled: document.querySelector('[data-wz-save]')?.disabled,
    hint: document.querySelector('[data-wz-save-hint]')?.textContent,
    people: Object.keys(window.__TREE.getState().persons).length,
    focus: document.activeElement?.getAttribute('data-wz-sex') || document.activeElement?.tagName
  };
});
assert(first.open && first.tab === 'add', 'the +Child action opens the wizard in the Add tab');
assert(first.labels.join('|') === '♂Male|♀Female|?Unknown'.replace(/[♂♀?]/g, (m) => m) || first.labels.map(l => l.replace(/^[♂♀?]\s*/, '')).join('|') === 'Male|Female|Unknown', 'step 1 is a three-way Male / Female / Unknown choice: ' + first.labels.join('|'));
assert(first.heights.every(h => h >= 44), 'sex choices are large tap targets (' + first.heights.join(',') + 'px)');
assert(first.roles.every(r => r.startsWith('radio/')), 'sex choices expose radio semantics');
assert((await steps()) === 'sex:active', 'only the sex step is shown at first');
assert(first.skip && first.saveDisabled === true && /first name/i.test(first.hint || ''), 'step has Skip; Save waits for a first name');
assert(first.people === 3, 'opening the wizard creates nobody');

await click('[data-wz-sex="F"]');
await settle();
const afterSex = await page.evaluate(() => ({
  surname: document.getElementById('wz-surname')?.value,
  chip: document.querySelector('[data-wizard-summary="sex"]')?.textContent,
  focus: document.activeElement?.id
}));
assert((await steps()) === 'sex:done,name:active', 'choosing Female collapses step 1 to a chip and reveals Name');
assert(afterSex.chip === 'Female', 'the sex chip reads Female');
assert(afterSex.surname === 'Patil', 'the surname is smart-defaulted from the father (Patil)');
assert(afterSex.focus === 'wz-given', 'focus moves to the first name');
await page.type('#wz-given', 'Asha');
await settle();
const typed = await page.evaluate(() => ({
  saveDisabled: document.querySelector('[data-wz-save]')?.disabled,
  nextDisabled: document.querySelector('[data-wz-next="name"]')?.disabled,
  givenMr: document.getElementById('wz-given-mr')?.value,
  surnameMr: document.getElementById('wz-surname-mr')?.value
}));
assert(typed.saveDisabled === false && typed.nextDisabled === false, 'Save and Next turn on once a first name is typed');
assert(/[\u0900-\u097F]/.test(typed.givenMr || '') && /[\u0900-\u097F]/.test(typed.surnameMr || ''), 'Marathi names fill in as you type (' + typed.givenMr + ' ' + typed.surnameMr + ')');
assert((await steps()) === 'sex:done,name:active', 'the next step stays hidden until Next');
await page.keyboard.press('Enter');
await settle();
assert((await steps()) === 'sex:done,name:done,living:active', 'Enter (Next) collapses Name and reveals Living status');
const nameChip = await page.evaluate(() => document.querySelector('[data-wizard-summary="name"]')?.textContent || '');
assert(/^Asha Patil · [\u0900-\u097F]/.test(nameChip), 'the name chip shows Latin and Marathi names: ' + nameChip);
const livingPre = await page.evaluate(() => document.querySelector('[data-wz-living="living"]')?.classList.contains('is-selected'));
assert(livingPre, 'a child is preselected as Living');
await click('[data-wz-next="living"]');
await settle();
assert((await steps()) === 'sex:done,name:done,living:done,dates:active', 'Next on Living reveals Birth');
const datesUi = await page.evaluate(() => ({
  date: !!document.querySelector('#form-add-wizard [data-qe-date="birth"]'),
  place: !!document.getElementById('wz-birth-place')
}));
assert(datesUi.date && datesUi.place, 'Birth step has the date controls and the birth place');
await click('[data-wz-skip="dates"]');
await settle();
const skipped = await page.evaluate(() => ({
  state: document.querySelector('[data-wizard-step="dates"]')?.getAttribute('data-step-state'),
  text: document.querySelector('[data-wizard-summary="dates"]')?.textContent
}));
assert(skipped.state === 'skipped' && skipped.text === 'Skipped', 'Skip collapses Birth to a “Skipped” chip');
assert((await steps()) === 'sex:done,name:done,living:done,dates:skipped,more:active', 'after Birth comes the optional rest');
const deathHidden = await page.evaluate(() => !document.querySelector('[data-wz-death]'));
assert(deathHidden, 'death details are not asked for a living person');
await click('[data-wizard-chip="name"]');
await settle();
assert((await steps()) === 'sex:done,name:active,living:done,dates:skipped', 'tapping a chip re-opens that step and keeps the others collapsed');
const reopenedValue = await page.evaluate(() => document.getElementById('wz-given')?.value);
assert(reopenedValue === 'Asha', 're-opened step keeps what was typed');
await click('[data-wz-next="name"]');
await settle();
assert((await steps()).endsWith('more:active'), 'Next on a re-opened step returns to the next open step');
await click('[data-wz-save]');
await settle(250);
const saved = await page.evaluate(() => {
  const T = window.__TREE;
  const st = T.getState();
  const id = Object.keys(st.persons).find(k => !['p_ravi', 'p_lila', 'p_dev'].includes(k));
  const p = st.persons[id];
  const ui = T.getUi();
  const fam = st.families.f1;
  const sections = [...document.querySelectorAll('[data-edit-section-body]')].map(b => b.classList.contains('hidden'));
  return {
    id, sex: p && p.sex, given: p && p.given, surname: p && p.surname, living: p && p.livingStatus, givenMr: p && p.givenMr,
    inFamily: fam.children.some(c => c.personId === id),
    wizard: ui.addWizard, tab: ui.inspectorTab, selected: st.selectedPersonId,
    allClosed: sections.length > 0 && sections.every(Boolean),
    identity: document.querySelector('[data-section-summary="identity"]')?.textContent
  };
});
assert(saved.sex === 'F' && saved.given === 'Asha' && saved.surname === 'Patil' && saved.living === 'living', 'Save creates the child with the wizard values: ' + JSON.stringify(saved));
assert(/[\u0900-\u097F]/.test(saved.givenMr || ''), 'the child gets a Marathi first name');
assert(saved.inFamily, 'the child joins Ravi and Lila’s family');
assert(saved.wizard === null && saved.tab === 'edit' && saved.selected === saved.id, 'after Save the new person opens in the Edit tab');
assert(saved.allClosed && saved.identity === 'Asha Patil · Female · Living', 'the new person shows read-only sections: ' + saved.identity);
const undone = await page.evaluate(() => { window.__TREE.undo(); return Object.keys(window.__TREE.getState().persons).length; });
assert(undone === 3, 'one undo removes the whole new person');

// ---- 2. Sex choice saves M / F / U; preselect from the relationship --------
async function quickAdd(anchor, rel, sexClick, given) {
  await page.evaluate((a, r) => window.__TREE.openAddWizard(a, r), anchor, rel);
  await settle(200);
  const pre = await page.evaluate(() => document.querySelector('.osr-wz-choice.is-selected')?.getAttribute('data-wz-sex') || '');
  if (sexClick) await click(`[data-wz-sex="${sexClick}"]`);
  else await click('[data-wz-next="sex"]');
  await settle();
  await page.evaluate((g) => { const i = document.getElementById('wz-given'); i.value = g; i.dispatchEvent(new Event('input', { bubbles: true })); }, given);
  await click('[data-wz-save]');
  await settle(200);
  const p = await page.evaluate((g) => Object.values(window.__TREE.getState().persons).find(x => x.given === g) || null, given);
  return { pre, p };
}
await load();
const spouse = await quickAdd('p_lila', 'spouse', null, 'Mark');
assert(spouse.pre === 'M' && spouse.p && spouse.p.sex === 'M', 'a spouse for Lila is preselected Male and saves M');
const daughter = await quickAdd('p_ravi', 'child', 'F', 'Rina');
assert(daughter.pre === '' && daughter.p && daughter.p.sex === 'F', 'a child has no preselect; Female saves F');
const unknown = await quickAdd('p_ravi', 'child', 'U', 'Kiran');
assert(unknown.p && unknown.p.sex === 'U', 'Unknown saves U');
const parent = await quickAdd('p_lila', 'parent', null, 'Henry');
assert(parent.pre === 'M' && parent.p && parent.p.sex === 'M' && parent.p.surname === 'Patil', 'a first parent is preselected Male and the surname defaults from the child');

// ---- 3. Deceased: death details only then; dates saved ----------------------
await load();
await page.evaluate(() => window.__TREE.openAddWizard('p_lila', 'parent'));
await settle(200);
await click('[data-wz-sex="F"]');
await settle();
await page.evaluate(() => { const i = document.getElementById('wz-given'); i.value = 'Grace'; i.dispatchEvent(new Event('input', { bubbles: true })); const s = document.getElementById('wz-surname'); s.value = 'Brook'; s.dispatchEvent(new Event('input', { bubbles: true })); });
await click('[data-wz-next="name"]');
await settle();
await click('[data-wz-living="deceased"]');
await settle();
await page.evaluate(() => {
  const y = document.querySelector('#form-add-wizard [data-qe-date="birth"] [data-qe-year]'); y.value = '1921';
  y.dispatchEvent(new Event('input', { bubbles: true }));
  const pl = document.getElementById('wz-birth-place'); pl.value = 'Satara'; pl.dispatchEvent(new Event('input', { bubbles: true }));
});
await click('[data-wz-next="dates"]');
await settle();
const datesChip = await page.evaluate(() => document.querySelector('[data-wizard-summary="dates"]')?.textContent || '');
assert(/^Born .*1921, Satara/.test(datesChip), 'the Birth chip reads like “Born 1921, Satara”: ' + datesChip);
const deathShown = await page.evaluate(() => !!document.querySelector('[data-wz-death] [data-qe-date="death"]'));
assert(deathShown, 'death details appear in the optional step for a deceased person');
await page.evaluate(() => {
  const y = document.querySelector('[data-wz-death] [data-qe-year]'); y.value = '1990';
  const pl = document.getElementById('wz-death-place'); pl.value = 'Pune';
});
await click('[data-wz-save]');
await settle(200);
const grace = await page.evaluate(() => Object.values(window.__TREE.getState().persons).find(x => x.given === 'Grace'));
const gb = (grace.events || []).find(e => e.type === 'BIRT') || {};
const gd = (grace.events || []).find(e => e.type === 'DEAT') || {};
assert(grace.sex === 'F' && grace.surname === 'Brook' && grace.livingStatus === 'deceased', 'Grace Brook saves as a deceased woman');
assert(/1921/.test(gb.date || '') && gb.place === 'Satara' && /1990/.test(gd.date || '') && gd.place === 'Pune', 'birth and death details save with the person');

// ---- 4. Cancel with typed values asks first ----------------------------------
await load();
await page.evaluate(() => window.__TREE.openAddWizard('p_ravi', 'sibling'));
await settle(200);
await click('[data-wz-skip="sex"]');
await settle();
await page.evaluate(() => { const i = document.getElementById('wz-given'); i.value = 'Sunil'; i.dispatchEvent(new Event('input', { bubbles: true })); });
await click('[data-wz-cancel]');
await settle();
const asked = await page.evaluate(() => !document.getElementById('modal-unsaved').classList.contains('hidden'));
assert(asked, 'Cancel with a typed name shows the Discard / Keep editing guard');
await click('#unsaved-keep');
await settle();
const kept = await page.evaluate(() => ({ wiz: !!window.__TREE.wizardState(), given: document.getElementById('wz-given')?.value }));
assert(kept.wiz && kept.given === 'Sunil', 'Keep editing returns to the wizard with the name intact');
await click('[data-wz-cancel]');
await settle();
await click('#unsaved-discard');
await settle(200);
const discarded = await page.evaluate(() => ({ wiz: window.__TREE.wizardState(), n: Object.keys(window.__TREE.getState().persons).length, add: !!document.querySelector('[data-quick-rel="parent"]') }));
assert(discarded.wiz === null && discarded.n === 3 && discarded.add, 'Discard closes the wizard without adding anyone');

// ---- 5. Edit panel: read-only sections, click-to-edit, keyboard, guard ----
await load();
await page.evaluate(() => window.__TREE.openInspector('p_ravi', 'edit'));
await settle(250);
const ro = await page.evaluate(() => {
  const bodies = [...document.querySelectorAll('#form-edit-person-profile [data-edit-section-body]')];
  const heads = [...document.querySelectorAll('[data-edit-section-toggle]')];
  return {
    keys: [...document.querySelectorAll('[data-edit-section]')].map(s => s.getAttribute('data-edit-section')).join(','),
    allHidden: bodies.every(b => b.classList.contains('hidden')),
    identity: document.querySelector('[data-section-summary="identity"]')?.textContent,
    birth: document.querySelector('[data-section-summary="birth"]')?.textContent,
    contact: document.querySelector('[data-section-summary="contact"]')?.textContent,
    contactEmpty: document.querySelector('[data-section-summary="contact"]')?.classList.contains('is-empty'),
    bar: (() => { const b = document.querySelector('[data-edit-savebar]'); return !!b && b.classList.contains('hidden') && getComputedStyle(b).display === 'none'; })(),
    aria: heads.every(h => h.getAttribute('aria-expanded') === 'false' && h.getAttribute('aria-controls')),
    tags: heads.every(h => h.tagName === 'BUTTON'),
    heights: heads.map(h => Math.round(h.getBoundingClientRect().height))
  };
});
assert(ro.keys === 'identity,birth,status,portrait,contact,family', 'Edit tab has Identity (Marathi spelling inside), Birth, Status & death, Portrait & bio, Contact and Family links: ' + ro.keys);
assert(ro.allHidden && ro.bar === true, 'closed sections show no form fields and no Save bar');
assert(ro.identity === 'Ravi Patil · Male · Living', 'Identity reads as plain text: ' + ro.identity);
assert(/^Born (12 Mar|Mar 12) 1950, Pune$/.test(ro.birth || ''), 'Birth reads “Born Mar 12 1950, Pune” in the app’s date style: ' + ro.birth);
assert(ro.contactEmpty && ro.contact === 'Add an email address', 'an empty section shows a subtle “Add an email address” prompt');
assert(ro.aria && ro.tags && ro.heights.every(h => h >= 44), 'section headers are buttons with aria-expanded / aria-controls and ≥44px tall');

await page.focus('[data-edit-section-toggle="birth"]');
await page.keyboard.press('Enter');
await settle();
const opened = await page.evaluate(() => ({
  hidden: document.querySelector('[data-edit-section-body="birth"]').classList.contains('hidden'),
  expanded: document.querySelector('[data-edit-section-toggle="birth"]').getAttribute('aria-expanded'),
  others: [...document.querySelectorAll('[data-edit-section-body]')].filter(b => !b.classList.contains('hidden')).length,
  bar: !document.querySelector('[data-edit-savebar]').classList.contains('hidden'),
  hint: document.querySelector('[data-edit-savebar-hint]')?.textContent,
  focusIn: !!document.activeElement?.closest('[data-edit-section-body="birth"]'),
  remembered: !!window.__TREE.getUi().editSections.birth
}));
assert(!opened.hidden && opened.expanded === 'true' && opened.others === 1, 'Enter on the Birth header opens only that section');
assert(opened.bar && /Birth/.test(opened.hint || ''), 'the pinned Save bar appears and names the open section');
assert(opened.focusIn && opened.remembered, 'focus moves into the section and uiState remembers it is open');
await page.focus('[data-edit-section-toggle="contact"]');
await page.keyboard.press('Space');
await settle();
const spaceOpen = await page.evaluate(() => !document.querySelector('[data-edit-section-body="contact"]').classList.contains('hidden'));
assert(spaceOpen, 'Space also opens a section');
await click('[data-edit-section-toggle="contact"]');
await settle();

await page.evaluate(() => { const i = document.getElementById('qe-birth-place'); i.value = 'Mumbai'; i.dispatchEvent(new Event('input', { bubbles: true })); });
await click('[data-edit-section-toggle="birth"]');
await settle();
const guard = await page.evaluate(() => !document.getElementById('modal-unsaved').classList.contains('hidden'));
assert(guard, 'closing a section with changes asks Discard / Keep editing');
await click('#unsaved-discard');
await settle();
const restored = await page.evaluate(() => ({
  place: document.getElementById('qe-birth-place')?.value,
  hidden: document.querySelector('[data-edit-section-body="birth"]').classList.contains('hidden'),
  stored: (window.__TREE.getState().persons.p_ravi.events || []).find(e => e.type === 'BIRT').place
}));
assert(restored.place === 'Pune' && restored.hidden && restored.stored === 'Pune', 'Discard restores the section and returns it to read-only');

await click('[data-edit-section-toggle="birth"]');
await settle();
await page.evaluate(() => { const i = document.getElementById('qe-birth-place'); i.value = 'Mumbai'; i.dispatchEvent(new Event('input', { bubbles: true })); });
await click('[data-edit-save]');
await settle(250);
const afterSave = await page.evaluate(() => {
  const b = (window.__TREE.getState().persons.p_ravi.events || []).find(e => e.type === 'BIRT');
  return {
    place: b.place, date: b.date,
    tab: window.__TREE.getUi().inspectorTab,
    open: Object.keys(window.__TREE.getUi().editSections || {}).length,
    summary: document.querySelector('[data-section-summary="birth"]')?.textContent,
    focus: document.activeElement?.getAttribute('data-edit-section-toggle')
  };
});
assert(afterSave.place === 'Mumbai' && /^(12 Mar|Mar 12) 1950$/.test(afterSave.date), 'Save writes the birth place and keeps the date (' + afterSave.date + ')');
assert(afterSave.tab === 'edit' && afterSave.open === 0 && /Mumbai/.test(afterSave.summary || ''), 'after Save the section is read-only again and shows the new place');
assert(afterSave.focus === 'birth', 'focus returns to the saved section header');

await click('[data-edit-section-toggle="portrait"]');
await settle();
await page.evaluate(() => window.__TREE.renderAll());
await settle();
const rememberedOpen = await page.evaluate(() => !document.querySelector('[data-edit-section-body="portrait"]').classList.contains('hidden'));
assert(rememberedOpen, 'an open section stays open across re-renders (uiState)');

// ---- 6. Pinned Save bar at phone width ---------------------------------
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
await load();
await page.evaluate(() => { const ui = window.__TREE.getUi(); ui.editSections = { identity: true, marathi: true, birth: true, status: true }; window.__TREE.openInspector('p_ravi', 'edit'); });
await settle(400);
const phoneBar = await page.evaluate(() => {
  const bar = document.querySelector('[data-edit-savebar]');
  const r = bar.getBoundingClientRect();
  const save = bar.querySelector('[data-edit-save]').getBoundingClientRect();
  const scroller = document.getElementById('inspector-body');
  return { top: r.top, bottom: r.bottom, vh: window.innerHeight, pos: getComputedStyle(bar).position, saveH: save.height, saveW: save.width, scrolls: scroller.scrollHeight > scroller.clientHeight };
});
assert(phoneBar.pos === 'sticky' && phoneBar.scrolls, 'the Save bar is sticky inside the scrolling panel');
assert(phoneBar.top >= 0 && phoneBar.bottom <= phoneBar.vh + 1, 'the Save bar is visible at 390px without scrolling (' + Math.round(phoneBar.top) + '–' + Math.round(phoneBar.bottom) + ' of ' + phoneBar.vh + ')');
assert(phoneBar.saveH >= 44 && phoneBar.saveW >= 44, 'the Save button is a 44px tap target');
await page.evaluate(() => { const s = document.getElementById('inspector-body'); s.scrollTop = Math.floor(s.scrollHeight / 3); });
await settle();
const midBar = await page.evaluate(() => { const r = document.querySelector('[data-edit-savebar]').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: window.innerHeight }; });
assert(midBar.bottom <= midBar.vh + 1 && midBar.top > 0, 'the Save bar stays pinned while scrolling');
await page.evaluate(() => window.__TREE.openAddWizard('p_ravi', 'child'));
await settle(300);
const wzBar = await page.evaluate(() => { const r = document.querySelector('[data-wz-savebar]').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: window.innerHeight }; });
assert(wzBar.top >= 0 && wzBar.bottom <= wzBar.vh + 1, 'the wizard Save bar is visible at phone width');
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });

// ---- 7. Marathi UI -----------------------------------------------------
await page.evaluate(() => window.__TREE.setUiLanguage('mr'));
await load();
await page.evaluate(() => window.__TREE.openAddWizard('p_ravi', 'child'));
await settle(250);
const mr = await page.evaluate(() => ({
  labels: [...document.querySelectorAll('[data-wz-sex]')].map(b => b.textContent.replace(/[♂♀?]/g, '').trim()).join('|'),
  title: document.getElementById('osr-wz-title')?.textContent,
  skip: document.querySelector('[data-wz-skip="sex"]')?.textContent.trim()
}));
assert(mr.labels === 'पुरुष|स्त्री|अज्ञात', 'Marathi UI shows पुरुष / स्त्री / अज्ञात: ' + JSON.stringify(mr));
assert(mr.title === 'अपत्य जोडा' && mr.skip === 'वगळा', 'wizard title and Skip are in Marathi');
await click('[data-wz-sex="M"]');
await settle();
const mrName = await page.evaluate(() => ({
  hidden: document.getElementById('wz-mr-block')?.classList.contains('hidden'),
  link: document.querySelector('[data-osr-disclose="mr"]')?.textContent.trim(),
  chip: document.querySelector('[data-wizard-summary="sex"]')?.textContent
}));
assert(mrName.hidden === true && mrName.link === 'मराठी स्पेलिंग बदला' && mrName.chip === 'पुरुष', 'Marathi UI: Marathi boxes stay behind “मराठी स्पेलिंग बदला”: ' + JSON.stringify(mrName));
await page.evaluate(() => { window.__TREE.getUi().addWizard = null; window.__TREE.getUi().editSections = {}; window.__TREE.openInspector('p_ravi', 'edit'); });
await settle(250);
const mrSec = await page.evaluate(() => ({
  title: document.querySelector('[data-edit-section="identity"] .osr-sec-title')?.textContent,
  identity: document.querySelector('[data-section-summary="identity"]')?.textContent,
  contact: document.querySelector('[data-section-summary="contact"]')?.textContent,
  sr: document.querySelector('[data-edit-section-toggle="birth"] [data-section-action-label]')?.textContent
}));
assert(mrSec.title === 'ओळख' && /पुरुष · जिवंत$/.test(mrSec.identity || ''), 'Marathi section titles and summaries: ' + mrSec.title + ' / ' + mrSec.identity);
assert(mrSec.contact === 'ईमेल पत्ता जोडा' && mrSec.sr === 'जन्म संपादित करा', 'Marathi empty prompt and screen-reader label');
await page.evaluate(() => window.__TREE.setUiLanguage('en'));

// ---- 8. v2: one name box, Marathi spelling behind a link, titles group, prefix on cards
{
  const map = { 'Dr.': 'डॉ.', 'Prof.': 'प्रा.', 'Adv.': 'ॲड.', 'Er.': 'इं.', 'Eng.': 'इं.', 'Capt.': 'कॅप्टन', 'Shri': 'श्री.', 'Smt.': 'श्रीमती', 'Mr.': 'श्री.', 'Mrs.': 'सौ.', 'Ms.': 'कु.', 'Miss': 'कु.' };
  const bad = Object.entries(map).filter(([en, mr]) => W.prefixLabel(en, 'mr') !== mr);
  assert(bad.length === 0, 'English titles map to Marathi (Dr.→डॉ., Prof.→प्रा., Adv.→ॲड., Er./Eng.→इं., Capt.→कॅप्टन, Shri/Mr.→श्री., Smt.→श्रीमती, Mrs.→सौ., Ms./Miss→कु.): ' + JSON.stringify(bad));
  assert(W.prefixLabel('डॉ.', 'mr') === 'डॉ.' && W.prefixLabel('डॉ.', 'en') === 'Dr.' && W.prefixLabel('Dr.', 'en') === 'Dr.' && W.prefixLabel('Col.', 'mr') === 'Col.', 'a Marathi title is used as typed (and reads Dr. in English); unknown titles show as typed');
  assert(W.nameWithPrefix({ prefix: 'Dr.' }, 'रवि पाटील', 'mr') === 'डॉ. रवि पाटील' && W.nameWithPrefix({ prefix: 'Dr.' }, 'Ravi Patil', 'en') === 'Dr. Ravi Patil' && W.nameWithPrefix({}, 'Ravi Patil', 'en') === 'Ravi Patil', 'nameWithPrefix puts the title in front only when there is one');
  assert(W.titlesSummary({ prefix: 'Dr.', suffix: 'Jr.', nickname: 'Rav' }, 'mr') === 'डॉ. · Jr. · “Rav”', 'titles summary: ' + W.titlesSummary({ prefix: 'Dr.', suffix: 'Jr.', nickname: 'Rav' }, 'mr'));
  const { redactPersonForGuest } = await import('../src/share-core.js');
  const g = redactPersonForGuest({ id: 'x', given: 'Ravi', surname: 'Patil', prefix: 'Dr.', suffix: 'Jr.', nickname: 'Rav', livingStatus: 'living', emails: ['a@example.com'] });
  assert(g.prefix === 'Dr.' && g.suffix === 'Jr.' && g.nickname === 'Rav' && g.emails.length === 0, 'guest redaction keeps title/suffix/nickname and still drops private fields');
}
await page.evaluate(() => window.__TREE.setUiLanguage('en'));
await load();
await page.evaluate(() => window.__TREE.openAddWizard('p_ravi', 'child'));
await settle(300);
await click('[data-wz-sex="M"]');
await settle(150);
const v2VisibleInputs = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel + ' input:not([type="hidden"])')]
  .filter(el => el.offsetParent !== null).map(el => el.id), sel);
const v2NameStep1 = await page.evaluate(() => ({
  surnameText: document.querySelector('#form-add-wizard [data-surname-text]')?.textContent.trim(),
  surnameHidden: document.getElementById('wz-surname-block')?.classList.contains('hidden'),
  mrHidden: document.getElementById('wz-mr-block')?.classList.contains('hidden'),
  titlesHidden: document.getElementById('wz-titles-block')?.classList.contains('hidden'),
  titlesLabel: document.querySelector('#form-add-wizard [data-osr-disclose="titles"]')?.textContent.replace(/\s+/g, ' ').trim(),
  mrLink: document.querySelector('#form-add-wizard [data-osr-disclose="mr"]')?.textContent.trim(),
  googleVisible: [...document.querySelectorAll('#form-add-wizard [data-mr-google-btn]')].filter(el => el.offsetParent !== null).length,
  menuButtons: document.querySelectorAll('#form-add-wizard [data-mr-menu-toggle]').length,
  linkHeight: Math.round(document.querySelector('#form-add-wizard [data-osr-disclose="mr"]')?.getBoundingClientRect().height || 0),
  pencilHeight: Math.round(document.querySelector('#form-add-wizard [data-osr-disclose="surname"]')?.getBoundingClientRect().height || 0)
}));
const v2Shown1 = await v2VisibleInputs('[data-wizard-step="name"]');
assert(v2Shown1.join() === 'wz-given', 'the Name step shows only ONE text box (given name): ' + v2Shown1.join());
assert(v2NameStep1.surnameText === 'Patil' && v2NameStep1.surnameHidden, 'the prefilled surname is plain text (“Patil”) with the box hidden');
assert(v2NameStep1.mrHidden && v2NameStep1.mrLink === 'Edit Marathi spelling' && v2NameStep1.googleVisible === 0, 'Marathi boxes and Google links are hidden behind “Edit Marathi spelling”');
assert(v2NameStep1.titlesHidden && /^\+ Nickname, title & suffix/.test(v2NameStep1.titlesLabel), 'the “Nickname, title & suffix” group is closed: ' + v2NameStep1.titlesLabel);
assert(v2NameStep1.menuButtons === 2 && v2NameStep1.linkHeight >= 44 && v2NameStep1.pencilHeight >= 44, 'one Suggest menu per Marathi box; link and pencil are 44px tap targets');
await page.focus('#wz-given');
await page.keyboard.type('Arjun');
await settle(100);
const v2Preview = await page.evaluate(() => document.querySelector('#form-add-wizard [data-mr-preview-text]')?.textContent);
assert(v2Preview === 'अर्जुन पाटील', 'Marathi spelling fills automatically as you type: ' + v2Preview);
await click('#form-add-wizard [data-osr-disclose="mr"]');
await settle(100);
const v2MrOpen = await page.evaluate(() => {
  const btn = document.querySelector('#wz-mr-block [data-mr-google="givenMr"] [data-mr-menu-toggle]');
  const before = [...document.querySelectorAll('#form-add-wizard [data-mr-google-btn]')].filter(el => el.offsetParent !== null).length;
  btn.click();
  const menu = document.querySelector('#wz-mr-block [data-mr-google="givenMr"] [data-mr-menu]');
  const items = [...menu.querySelectorAll('[role="menuitem"]')].filter(el => el.offsetParent !== null).map(el => el.textContent.trim());
  return { visible: !document.getElementById('wz-mr-block').classList.contains('hidden'), givenMr: document.getElementById('wz-given-mr').value, before, items, expanded: btn.getAttribute('aria-expanded') };
});
assert(v2MrOpen.visible && v2MrOpen.givenMr === 'अर्जुन' && v2MrOpen.before === 0, 'the link reveals the Marathi boxes, already filled; Google stays folded away');
assert(v2MrOpen.expanded === 'true' && v2MrOpen.items.length === 2 && /Suggest again/.test(v2MrOpen.items[0]) && /Correct with Google/.test(v2MrOpen.items[1]), 'the Suggest menu holds “Suggest again” and “Google सुचवा / Correct with Google”: ' + v2MrOpen.items.join(' | '));
await page.keyboard.press('Escape');
await settle(80);
const v2MenuClosed = await page.evaluate(() => ({ hidden: document.querySelector('#wz-mr-block [data-mr-google="givenMr"] [data-mr-menu]').classList.contains('hidden'), open: window.__TREE.getUi().inspectorOpen }));
assert(v2MenuClosed.hidden && v2MenuClosed.open, 'Esc closes only the Suggest menu');
await click('#form-add-wizard [data-osr-disclose="surname"]');
await settle(80);
const v2SurnameBox = await page.evaluate(() => ({ visible: document.getElementById('wz-surname').offsetParent !== null, value: document.getElementById('wz-surname').value, focus: document.activeElement?.id }));
assert(v2SurnameBox.visible && v2SurnameBox.value === 'Patil' && v2SurnameBox.focus === 'wz-surname', 'the pencil turns the surname into a box (focused)');
await click('#form-add-wizard [data-osr-disclose="titles"]');
await settle(80);
const v2TitlesOpen = await page.evaluate(() => ({
  visible: !document.getElementById('wz-titles-block').classList.contains('hidden'),
  expanded: document.querySelector('#form-add-wizard [data-osr-disclose="titles"]').getAttribute('aria-expanded'),
  ids: [...document.querySelectorAll('#wz-titles-block input')].map(i => i.id).join(),
  options: [...document.querySelectorAll('#wz-prefix-options option')].map(o => o.value).slice(0, 3).join()
}));
assert(v2TitlesOpen.visible && v2TitlesOpen.expanded === 'true' && v2TitlesOpen.ids === 'wz-prefix,wz-suffix,wz-nickname', 'clicking opens Title, Suffix and Nickname: ' + v2TitlesOpen.ids);
assert(v2TitlesOpen.options === 'Dr.,Prof.,Adv.', 'title box suggests Dr., Prof., Adv., …');
await page.evaluate(() => {
  const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
  set('wz-prefix', 'Dr.'); set('wz-nickname', 'Ajju');
});
await settle(80);
const v2Tsum = await page.evaluate(() => document.querySelector('#form-add-wizard [data-titles-summary]')?.textContent);
assert(v2Tsum === 'Dr. · “Ajju”', 'the group header shows what was entered: ' + v2Tsum);
await click('[data-wz-next="name"]');
await settle(150);
const v2NameChip = await page.evaluate(() => document.querySelector('[data-wizard-summary="name"]')?.textContent);
assert(/^Dr\. Arjun Patil · डॉ\. अर्जुन पाटील · “Ajju”$/.test(v2NameChip || ''), 'the Name chip reads the title too: ' + v2NameChip);
const v2NewId = await page.evaluate(() => window.__TREE.saveAddWizard());
await settle(300);
const v2Saved = await page.evaluate((id) => {
  const p = window.__TREE.getState().persons[id];
  const card = document.querySelector(`[data-person-card="${id}"] .card-name`);
  return { prefix: p.prefix, nickname: p.nickname, nicknameMr: p.nicknameMr, suffix: p.suffix, given: p.given, givenMr: p.givenMr, card: card?.textContent.trim(), header: document.getElementById('inspector-person-name')?.textContent };
}, v2NewId);
assert(v2Saved.prefix === 'Dr.' && v2Saved.nickname === 'Ajju' && v2Saved.suffix === undefined && v2Saved.given === 'Arjun' && v2Saved.givenMr === 'अर्जुन', 'Save stores prefix and nickname in the existing fields (empty suffix left out): ' + JSON.stringify(v2Saved));
assert(!!v2Saved.nicknameMr, 'the Marathi nickname is filled automatically: ' + v2Saved.nicknameMr);
assert(v2Saved.card === 'Dr. Arjun Patil' && /^Dr\. Arjun Patil/.test(v2Saved.header || ''), 'the tree card and panel header show “Dr. Arjun Patil”: ' + v2Saved.card + ' / ' + v2Saved.header);
await page.evaluate(() => window.__TREE.setUiLanguage('mr'));
await settle(200);
const v2MrCard = await page.evaluate((id) => {
  const el = document.querySelector(`[data-person-card="${id}"] .card-name`);
  const card = document.querySelector(`[data-person-card="${id}"]`);
  const r = el.getBoundingClientRect(), c = card.getBoundingClientRect();
  return { text: el.textContent.trim(), header: document.getElementById('inspector-person-name')?.textContent, fits: el.scrollWidth <= el.clientWidth + 1 && r.right <= c.right + 1 && r.bottom <= c.bottom + 1 };
}, v2NewId);
assert(v2MrCard.text === 'डॉ. अर्जुन पाटील' && /^डॉ\. अर्जुन पाटील/.test(v2MrCard.header || ''), 'Marathi UI shows “डॉ. अर्जुन पाटील” on the card and header: ' + v2MrCard.text);
assert(v2MrCard.fits, 'the card name stays inside the card');
// A long title + name still stays inside the card (two-line clamp).
await page.evaluate((id) => {
  window.__TREE.getState().persons.p_dev.prefix = 'प्रा.';
  window.__TREE.getState().persons.p_dev.given = 'Devendranath Shrinivas Krishnaji';
  window.__TREE.getState().persons.p_dev.givenMr = 'देवेंद्रनाथ श्रीनिवास कृष्णाजी';
  window.__TREE.setUiLanguage('mr');
}, v2NewId);
await settle(200);
const v2LongFit = await page.evaluate(() => {
  const el = document.querySelector('[data-person-card="p_dev"] .card-name');
  const card = document.querySelector('[data-person-card="p_dev"]');
  const r = el.getBoundingClientRect(), c = card.getBoundingClientRect();
  return { text: el.textContent.trim(), ok: r.right <= c.right + 1 && r.bottom <= c.bottom + 1 && getComputedStyle(el).webkitLineClamp === '2', title: el.getAttribute('title') };
});
assert(v2LongFit.ok && /^प्रा\. /.test(v2LongFit.text) && v2LongFit.title === v2LongFit.text, 'a long name with a title is clamped inside the card (full name in the tooltip): ' + v2LongFit.text);
// A Marathi title typed directly is used as typed (and reads in English UI).
await page.evaluate(() => { window.__TREE.getState().persons.p_lila.prefix = 'डॉ.'; window.__TREE.setUiLanguage('en'); });
await settle(200);
const v2LilaEn = await page.evaluate(() => document.querySelector('[data-person-card="p_lila"] .card-name')?.textContent.trim());
assert(v2LilaEn === 'Dr. Lila Patil', 'a Marathi title typed directly reads Dr. in the English UI: ' + v2LilaEn);

// ---- 9. Every add route still creates AND links the relative; Family links still edits
await page.evaluate(() => window.__TREE.setUiLanguage('en'));
await load();
async function addVia(route, anchor, rel, sex, given) {
  if (route === 'tab') {
    await page.evaluate((a) => { window.__TREE.getUi().addWizard = null; window.__TREE.openInspector(a, 'add'); }, anchor);
    await settle(300);
    await page.evaluate((r) => document.querySelector(`#inspector-body [data-quick-rel="${r}"]`).click(), rel);
  } else {
    await page.evaluate(() => { window.__TREE.getUi().addWizard = null; });
    await page.evaluate((a, r) => document.querySelector(`[data-person-card="${a}"] [data-quick-rel="${r}"]`).click(), anchor, rel);
  }
  await settle(350);
  const opened = await page.evaluate(() => { const w = window.__TREE.getUi().addWizard; return w ? w.anchorId + ':' + w.relType : null; });
  await click(`[data-wz-sex="${sex}"]`);
  await settle(120);
  await page.evaluate((g) => { const i = document.getElementById('wz-given'); i.value = g; i.dispatchEvent(new Event('input', { bubbles: true })); }, given);
  const before = await page.evaluate(() => Object.keys(window.__TREE.getState().persons));
  await click('[data-wz-save]');
  await settle(350);
  return page.evaluate(({ before, opened }) => {
    const st = window.__TREE.getState();
    const id = Object.keys(st.persons).find((k) => !before.includes(k));
    return { opened, id, p: id ? st.persons[id] : null, families: JSON.parse(JSON.stringify(st.families)) };
  }, { before, opened });
}
const famsWithChild = (fams, cid) => Object.values(fams).filter((f) => (f.children || []).some((c) => c.personId === cid));
const famsWithPartner = (fams, pid) => Object.values(fams).filter((f) => f.partner1Id === pid || f.partner2Id === pid);

// +Parent from the Add tab: the new parent is linked to the child (Ravi has no parents yet)
const addParent = await addVia('tab', 'p_ravi', 'parent', 'M', 'Gopal');
const parentFam = addParent.id && famsWithChild(addParent.families, 'p_ravi').find((f) => f.partner1Id === addParent.id || f.partner2Id === addParent.id);
assert(addParent.opened === 'p_ravi:parent' && addParent.p && addParent.p.given === 'Gopal' && addParent.p.sex === 'M', 'Add tab “+ New Parent” opens the wizard and creates the parent: ' + JSON.stringify(addParent.p && { given: addParent.p.given, sex: addParent.p.sex }));
assert(!!parentFam, '+Parent: the new parent’s family lists Ravi as a child (parent → child link)');
// Second +Parent (card bar) joins the SAME family as the other partner
const addParent2 = await addVia('card', 'p_ravi', 'parent', 'F', 'Sita');
const pf2 = famsWithChild(addParent2.families, 'p_ravi');
assert(addParent2.opened === 'p_ravi:parent' && pf2.length === 1 && [pf2[0].partner1Id, pf2[0].partner2Id].sort().join() === [addParent.id, addParent2.id].sort().join(), 'a second +Parent (card bar) becomes the other partner of the same parents’ family');
// +Spouse from the card bar: a union is created between Dev and the new spouse
const addSpouse = await addVia('card', 'p_dev', 'spouse', 'F', 'Maya');
const union = addSpouse.id && famsWithPartner(addSpouse.families, 'p_dev').find((f) => f.partner1Id === addSpouse.id || f.partner2Id === addSpouse.id);
assert(addSpouse.opened === 'p_dev:spouse' && addSpouse.p && addSpouse.p.sex === 'F' && !!union, '+Spouse (card bar) creates a union between Dev and Maya: ' + JSON.stringify(union || null));
assert(union && (union.status || 'married') === 'married', 'the new union defaults to married');
// +Child from the card bar on Ravi: linked to BOTH parents of Ravi & Lila’s union
const addChild = await addVia('card', 'p_ravi', 'child', 'F', 'Asha');
const cf = famsWithChild(addChild.families, addChild.id);
assert(addChild.opened === 'p_ravi:child' && cf.length === 1 && cf[0].id === 'f1' && [cf[0].partner1Id, cf[0].partner2Id].sort().join() === 'p_lila,p_ravi', '+Child is linked to both parents of the union (Ravi and Lila, family f1)');
assert(cf.length === 1 && cf[0].children.find((c) => c.personId === addChild.id).linkage === 'biological', 'the new child’s link is biological');
// +Sibling from the Add tab on Dev: shares Dev’s parents
const addSib = await addVia('tab', 'p_dev', 'sibling', 'M', 'Kiran');
const sf = famsWithChild(addSib.families, addSib.id).map((f) => f.id).join();
const df = famsWithChild(addSib.families, 'p_dev').map((f) => f.id).join();
assert(addSib.opened === 'p_dev:sibling' && sf === 'f1' && df === 'f1', '+Sibling (Add tab) shares Dev’s parents (family f1): ' + sf + ' / ' + df);
// +Child on Dev (now in a union with Maya): linked to Dev and Maya
const addGrand = await addVia('card', 'p_dev', 'child', 'U', 'Nila');
const gf = famsWithChild(addGrand.families, addGrand.id);
assert(gf.length === 1 && [gf[0].partner1Id, gf[0].partner2Id].sort().join() === ['p_dev', addSpouse.id].sort().join(), '+Child on Dev joins Dev and Maya’s union');

// Family links section still edits parents, unions and linkage
await load();
await page.evaluate(() => { const ui = window.__TREE.getUi(); ui.addWizard = null; ui.editSections = { family: true }; window.__TREE.openInspector('p_dev', 'edit'); });
await settle(300);
const famUi = await page.evaluate(() => ({
  parentBlock: !!document.querySelector('[data-edit-section-body="family"] [data-qe-parent-fam="f1"] [data-qe-linkage]'),
  summary: document.querySelector('[data-section-summary="family"]')?.textContent
}));
assert(famUi.parentBlock, 'Family links shows Dev’s parents (Ravi and Lila) with a link-type choice');
await page.evaluate(() => { const s = document.querySelector('[data-qe-parent-fam="f1"] [data-qe-linkage]'); s.value = 'adoptive'; s.dispatchEvent(new Event('change', { bubbles: true })); });
await click('[data-edit-save]');
await settle(350);
const linkAfter = await page.evaluate(() => window.__TREE.getState().families.f1.children.find((c) => c.personId === 'p_dev').linkage);
assert(linkAfter === 'adoptive', 'changing Dev’s parent link to Adopted and saving updates the family: ' + linkAfter);
await page.evaluate(() => { const ui = window.__TREE.getUi(); ui.editSections = { family: true }; window.__TREE.openInspector('p_ravi', 'edit'); });
await settle(300);
const unionUi = await page.evaluate(() => ({
  union: !!document.querySelector('[data-edit-section-body="family"] [data-qe-union="f1"] [data-qe-union-status]'),
  childRow: !!document.querySelector('[data-qe-union="f1"] [data-qe-linkage-child="p_dev"]')
}));
assert(unionUi.union && unionUi.childRow, 'Ravi’s Family links shows the union with Lila (status) and the child link rows');
await page.evaluate(() => {
  const s = document.querySelector('[data-qe-union="f1"] [data-qe-union-status]'); s.value = 'separated'; s.dispatchEvent(new Event('change', { bubbles: true }));
  const c = document.querySelector('[data-qe-union="f1"] [data-qe-linkage-child="p_dev"]'); c.value = 'step'; c.dispatchEvent(new Event('change', { bubbles: true }));
  const pl = document.querySelector('[data-qe-union="f1"] [data-qe-union-place]'); if (pl) { pl.value = 'Pune'; pl.dispatchEvent(new Event('input', { bubbles: true })); }
});
await click('[data-edit-save]');
await settle(350);
const unionAfter = await page.evaluate(() => { const f = window.__TREE.getState().families.f1; return { status: f.status, place: f.marriagePlace, link: f.children.find((c) => c.personId === 'p_dev').linkage }; });
assert(unionAfter.status === 'separated' && unionAfter.place === 'Pune' && unionAfter.link === 'step', 'Family links saves union status, marriage place and a child’s link type: ' + JSON.stringify(unionAfter));

// Edit panel Identity: same simplified layout
await load();
await page.evaluate(() => { const ui = window.__TREE.getUi(); ui.editSections = { identity: true }; window.__TREE.openInspector('p_ravi', 'edit'); });
await settle(300);
const v2Shown2 = await v2VisibleInputs('[data-edit-section-body="identity"]');
const v2Ident = await page.evaluate(() => ({
  preview: document.querySelector('#form-edit-person-profile [data-mr-preview-text]')?.textContent,
  surname: document.querySelector('#form-edit-person-profile [data-surname-text]')?.textContent.trim(),
  titlesHidden: document.getElementById('insp-titles-block')?.classList.contains('hidden'),
  googleVisible: [...document.querySelectorAll('#form-edit-person-profile [data-mr-google-btn]')].filter(el => el.offsetParent !== null).length,
  hooks: !!document.querySelector('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-btn]') && !!document.querySelector('#form-edit-person-profile [data-mr-suggest="givenMr"]')
}));
assert(v2Shown2.join() === 'insp-given', 'Edit Identity shows one given-name box (plus the Sex choice): ' + v2Shown2.join());
assert(v2Ident.preview === 'रवि पाटील' && v2Ident.surname === 'Patil' && v2Ident.titlesHidden && v2Ident.googleVisible === 0 && v2Ident.hooks, 'Edit Identity: Marathi spelling and surname as text, titles closed, Google folded into the Suggest menu: ' + JSON.stringify(v2Ident));
await page.evaluate(() => { const g = document.getElementById('insp-given'); g.value = 'Ravindra'; g.dispatchEvent(new Event('input', { bubbles: true })); });
await settle(80);
const v2Live = await page.evaluate(() => ({ preview: document.querySelector('#form-edit-person-profile [data-mr-preview-text]')?.textContent, mr: document.getElementById('insp-given-mr').value }));
assert(v2Live.preview !== 'रवि पाटील' && v2Live.preview.endsWith(' पाटील') && v2Live.mr === v2Live.preview.replace(/ पाटील$/, ''), 'editing the given name updates the Marathi spelling v2Live: ' + v2Live.preview);
await page.evaluate(() => { const g = document.getElementById('insp-given'); g.value = 'Ravi'; g.dispatchEvent(new Event('input', { bubbles: true })); });
await click('#form-edit-person-profile [data-osr-disclose="titles"]');
await settle(80);
await page.evaluate(() => { const el = document.getElementById('qe-prefix'); el.value = 'Prof.'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await click('[data-edit-save]');
await settle(400);
const v2AfterEdit = await page.evaluate(() => ({
  prefix: window.__TREE.getState().persons.p_ravi.prefix,
  given: window.__TREE.getState().persons.p_ravi.given,
  givenMr: window.__TREE.getState().persons.p_ravi.givenMr,
  card: document.querySelector('[data-person-card="p_ravi"] .card-name')?.textContent.trim(),
  summary: document.querySelector('[data-section-summary="identity"]')?.textContent
}));
assert(v2AfterEdit.prefix === 'Prof.' && v2AfterEdit.given === 'Ravi' && v2AfterEdit.givenMr === 'रवि' && v2AfterEdit.card === 'Prof. Ravi Patil' && /^Prof\. Ravi Patil · Male/.test(v2AfterEdit.summary || ''), 'saving the title from Edit shows “Prof. Ravi Patil” on the card and in the summary: ' + JSON.stringify(v2AfterEdit));
// Guest view keeps the title on the card
const v2GuestDoc = await page.evaluate(() => {
  const s = JSON.parse(JSON.stringify(window.__TREE.getState()));
  return s;
});
{
  const { buildGuestDocFields } = await import('../src/share-core.js');
  const doc = buildGuestDocFields(v2GuestDoc, { updatedAt: 1, updatedByEmail: 'sa@example.com', updatedByUid: 'u' });
  const guest = await page.evaluate((doc) => {
    window.__TREE.loadGuest(doc, { uid: 'anon-1' });
    return document.querySelector('[data-person-card="p_ravi"] .card-name')?.textContent.trim();
  }, doc);
  assert(guest === 'Prof. Ravi Patil', 'a share-link guest sees the title on the card: ' + guest);
}

assert(errs.length === 0, 'no page errors (' + errs.slice(0, 3).join(' | ') + ')');
await browser.close();
server.close();
if (failed.length) {
  console.log(`\n${failed.length} add-wizard check(s) failed`);
  process.exit(1);
}
console.log('All add-wizard and edit-section checks passed');

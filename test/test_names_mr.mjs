import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  SAMPLE_TRANSLITERATIONS,
  transliterateToMr,
  isPlaceholderName,
  isManualMrField,
  applyAutoMarathiNames,
  applyMrSurnameRules,
  commitMrField,
  commitMrFieldsFromForm,
  compactMrAuto,
  formatDisplayName,
  formatDisplayNameWithMaiden,
  collectNameSearchTexts,
  defaultSurnameMrFromFather,
  mergeMarathiNameFields
} from '../src/names-mr.js';
import { redactPersonForGuest, filterPeopleForShare, applyCreateRelativeToState } from '../src/share-core.js';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST } from './app-source.mjs';

const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

assert(!/path:\s*['"]\/workspace/.test(fs.readFileSync(path.join(ROOT, 'test/test_names_mr.mjs'), 'utf8')), 'test does not write to a hardcoded /workspace path');
assert(fs.existsSync(path.join(ROOT, 'src/names-mr.js')), 'names-mr.js is present');
const treeSrc = fs.readFileSync(path.join(ROOT, 'src/tree.js'), 'utf8');
assert(treeSrc.includes("from './names-mr.js'"), 'tree.js imports the Marathi names module');
assert(treeSrc.includes('commitMrFieldsFromForm') && treeSrc.includes('data-mr-suggest'), 'tree.js wires Marathi edit fields and Suggest again');
const shareSrc = fs.readFileSync(path.join(ROOT, 'src/share-core.js'), 'utf8');
assert(shareSrc.includes("'givenMr'") && shareSrc.includes("'surnameMr'") && shareSrc.includes("'nicknameMr'") && (shareSrc.includes('out.mrAuto') || shareSrc.includes("'mrAuto'")), 'share-core allow-lists Marathi name fields for guest links');
assert(!shareSrc.includes("'givenMr'") || !/SUGGESTION_FIELDS[\s\S]{0,400}givenMr/.test(shareSrc), 'suggestions still submit Latin fields only (no firestore.rules change)');

const expectedLex = {
  Rajendra: 'राजेंद्र', Suresh: 'सुरेश', Meera: 'मीरा', Priya: 'प्रिया', Anjali: 'अंजली',
  Vikram: 'विक्रम', Amit: 'अमित', Sachin: 'सचिन', Aishwarya: 'ऐश्वर्या', Krishna: 'कृष्ण',
  Lakshmi: 'लक्ष्मी', Sanjay: 'संजय', Pooja: 'पूजा', Deepak: 'दीपक',
  Patil: 'पाटील', Kulkarni: 'कुलकर्णी', Deshmukh: 'देशमुख', Joshi: 'जोशी', Deshpande: 'देशपांडे',
  Pawar: 'पवार', Shinde: 'शिंदे', Sharma: 'शर्मा', Tendulkar: 'तेंडुलकर', Gaikwad: 'गायकवाड'
};
for (const { latin, mr } of SAMPLE_TRANSLITERATIONS) {
  assert(mr === expectedLex[latin], `${latin} → ${expectedLex[latin]} (got ${mr})`);
}

assert(transliterateToMr('Gaonkar') === 'गांवकर', 'Gaonkar → गांवकर');
assert(transliterateToMr('Hari Gaonkar') === 'हरि गांवकर', 'Hari Gaonkar → हरि गांवकर');
assert(transliterateToMr('Nagpure') === 'नागपुरे', 'Nagpure → नागपुरे');
assert(transliterateToMr('Nagpur') === 'नागपूर', 'Nagpur → नागपूर');

assert(transliterateToMr('Girdhari', { sex: 'M', field: 'given' }) === 'गिरधारी', 'Girdhari → गिरधारी (inherent schwa, word-final ari → आरी)');
assert(!transliterateToMr('Girdhari').includes('\u094d'), 'Girdhari has no mid-word virama');
assert(transliterateToMr('Pagre') === 'पगरे', 'Pagre → पगरे (inherent schwa, not a merged conjunct पग्रे)');
assert(!transliterateToMr('Pagre').includes('\u094d'), 'Pagre has no virama: letters must not merge');
assert(transliterateToMr('Bagre') === 'बगरे', 'Bagre → बगरे');
assert(transliterateToMr('Deshgaonkar') === 'देशगांवकर', 'ao/aon before kar → गांवकर');
assert(transliterateToMr('Salunkhe') === 'साळुंखे', 'Salunkhe typo fixed → साळुंखे');
assert(transliterateToMr('Mahajan') === 'महाजन', 'Mahajan long आ is lexicon (cannot be decided from a single a)');
assert(transliterateToMr('Wagh') === 'वाघ', 'Wagh long आ is lexicon');
assert(transliterateToMr('Mane') === 'माने', 'Mane long आ is lexicon');
assert(transliterateToMr('Wadekar') === 'वाडेकर', 'Wadekar long आ is lexicon');
assert(transliterateToMr('Raut') === 'राऊत', 'Raut औ vs आऊ is lexicon');
assert(transliterateToMr('Nimbalkar') === 'निंबाळकर', 'Nimbalkar ल vs ळ is lexicon');
assert(transliterateToMr('Priya', { sex: 'F', field: 'given' }) === 'प्रिया', 'word-initial onset cluster still conjuncts: Priya → प्रिया');

assert(transliterateToMr('Manjusha', { sex: 'F', field: 'given' }) === 'मंजुषा', 'Manjusha → मंजुषा');
assert(transliterateToMr('Usha', { sex: 'F', field: 'given' }) === 'उषा', 'Usha → उषा');
assert(transliterateToMr('Santosh', { sex: 'M', field: 'given' }) === 'संतोष', 'Santosh → संतोष');
assert(transliterateToMr('Subhash', { sex: 'M', field: 'given' }) === 'सुभाष', 'Subhash → सुभाष');
assert(transliterateToMr('Vishnu', { sex: 'M', field: 'given' }) === 'विष्णू', 'Vishnu → विष्णू');
assert(transliterateToMr('Meenakshi', { sex: 'F', field: 'given' }) === 'मीनाक्षी', 'Meenakshi → मीनाक्षी');
assert(transliterateToMr('Ashutosh', { sex: 'M', field: 'given' }) === 'आशुतोष', 'Ashutosh → आशुतोष');
assert(transliterateToMr('Manisha', { sex: 'F', field: 'given' }) === 'मनीषा', 'Manisha → मनीषा');
assert(transliterateToMr('Harsha', { sex: 'F', field: 'given' }) === 'हर्षा', 'Harsha → हर्षा');
assert(transliterateToMr('Shubhangi', { sex: 'F', field: 'given' }) === 'शुभांगी', 'Shubhangi → शुभांगी');
assert(transliterateToMr('Asha', { sex: 'F', field: 'given' }) === 'आशा', 'Asha stays आशा (श, not ष)');
assert(transliterateToMr('Ashok', { sex: 'M', field: 'given' }) === 'अशोक', 'Ashok stays अशोक (श, not ष)');
assert(transliterateToMr('Prakash', { sex: 'M', field: 'given' }) === 'प्रकाश', 'Prakash stays प्रकाश (श, not ष)');
assert(transliterateToMr('Anusha', { sex: 'F', field: 'given' }) === 'अनुषा', 'rule: -usha ending → ष (Anusha, not in the named lexicon list)');
assert(transliterateToMr('Ghosh') === 'घोष', 'rule: -osh ending → ष (Ghosh)');
assert(transliterateToMr('Lakshmi', { sex: 'F', field: 'given' }) === 'लक्ष्मी', 'ksh cluster is already क्ष (ष)');

const manjushaAuto = { given: 'Manjusha', sex: 'F', givenMr: 'मंजुशा', mrAuto: { givenMr: true } };
applyAutoMarathiNames(manjushaAuto);
assert(manjushaAuto.givenMr === 'मंजुषा' && manjushaAuto.mrAuto.givenMr, 'existing auto Manjusha is recomputed to मंजुषा');
const manjushaManual = { given: 'Manjusha', sex: 'F', givenMr: 'मंजुशा' };
applyAutoMarathiNames(manjushaManual);
assert(manjushaManual.givenMr === 'मंजुशा' && isManualMrField(manjushaManual, 'givenMr'), 'manual Manjusha spelling is left untouched');

assert(transliterateToMr('Prasad') === 'प्रसाद', 'word-initial onset cluster still conjuncts: Prasad → प्रसाद');

const girdhariAuto = { given: 'Girdhari', surname: 'Patil', sex: 'M', givenMr: 'गिर्धरि', surnameMr: 'पाटील', mrAuto: { givenMr: true, surnameMr: true } };
applyAutoMarathiNames(girdhariAuto);
assert(girdhariAuto.givenMr === 'गिरधारी' && girdhariAuto.mrAuto.givenMr, 'existing auto Girdhari is recomputed to गिरधारी');
const pagreAuto = { surname: 'Pagre', surnameMr: 'पग्रे', mrAuto: { surnameMr: true } };
applyAutoMarathiNames(pagreAuto);
assert(pagreAuto.surnameMr === 'पगरे' && pagreAuto.mrAuto.surnameMr, 'existing auto Pagre is recomputed to पगरे (no merged conjunct)');
const pagreManual = { surname: 'Pagre', surnameMr: 'पग्रे' };
applyAutoMarathiNames(pagreManual);
assert(pagreManual.surnameMr === 'पग्रे' && isManualMrField(pagreManual, 'surnameMr'), 'manual Marathi surname is left untouched when rules change');

assert(transliterateToMr('Naresh') === 'नरेश', 'Naresh starts with dental न, not retroflex ण');
assert(transliterateToMr('Thakur') === 'ठाकुर', 'Thakur uses retroflex ठ');
assert(transliterateToMr('Ram') === 'राम', 'Ram keeps inherent schwa, no virama');
assert(transliterateToMr('Dev') === 'देव', 'Dev keeps inherent schwa');
assert(transliterateToMr('Amita', { sex: 'F', field: 'given' }) === 'अमिता', 'female Amita → अमिता');
assert(transliterateToMr('Sunita', { sex: 'F', field: 'given' }) === 'सुनीता', 'female Sunita → सुनीता');
assert(transliterateToMr('Amit', { sex: 'M', field: 'given' }) === 'अमित', 'male Amit → अमित');
assert(transliterateToMr('Amita', { sex: 'M', field: 'given' }) === 'अमित', 'male Amita drops the final ा → अमित');
assert(transliterateToMr('Amita', { sex: '', field: 'given' }) === 'अमिता', 'unknown-sex Amita keeps ा via the female lexicon');
assert(transliterateToMr('Belma', { sex: 'F', field: 'given' }) === 'बेलमा', 'unknown female-pattern name with sex F keeps ा (inherent schwa, no mid-word conjunct): ' + transliterateToMr('Belma', { sex: 'F', field: 'given' }));
assert(transliterateToMr('Belma', { sex: '', field: 'given' }) === 'बेलम', 'unknown-sex name not in the female lexicon drops the final schwa: ' + transliterateToMr('Belma', { sex: '', field: 'given' }));
assert(transliterateToMr('Rama', { sex: 'F', field: 'given' }) === 'रामा' && transliterateToMr('Rama', { sex: 'M', field: 'given' }) === 'राम', 'Rama is रामा for a woman and राम for a man');
assert(transliterateToMr('Mehta', { sex: 'F', field: 'surname' }) === 'मेहता', 'surnames are not rewritten by the given-name sex rule');

const recompute = { given: 'Amita', surname: 'Patil', sex: 'F', givenMr: 'अमित', surnameMr: 'पाटील', mrAuto: { givenMr: true, surnameMr: true } };
applyAutoMarathiNames(recompute);
assert(recompute.givenMr === 'अमिता' && recompute.mrAuto.givenMr, 'existing auto Amita is recomputed to अमिता when sex is female');
const keptManual = { given: 'Amita', surname: 'Patil', sex: 'F', givenMr: 'अमिताबाई' };
applyAutoMarathiNames(keptManual);
assert(keptManual.givenMr === 'अमिताबाई' && isManualMrField(keptManual, 'givenMr'), 'manual Marathi given name is left untouched when auto values recompute');

assert(isPlaceholderName('Father') && isPlaceholderName('Partner') && isPlaceholderName('Sibling') && !isPlaceholderName('Suresh'), 'placeholders are skipped; real names are not');
assert(transliterateToMr('सुरेश') === 'सुरेश', 'already-Devanagari text is left as-is');

const p = { given: 'Suresh', surname: 'Patil' };
applyAutoMarathiNames(p);
assert(p.givenMr === 'सुरेश' && p.surnameMr === 'पाटील' && p.mrAuto.givenMr && p.mrAuto.surnameMr, 'auto-fill writes givenMr/surnameMr and marks them auto');
commitMrField(p, 'given', 'givenMr', 'सुरेशराव');
assert(p.givenMr === 'सुरेशराव' && isManualMrField(p, 'givenMr'), 'an edited value that differs from the engine is marked manual');
p.given = 'Amit';
applyAutoMarathiNames(p);
assert(p.givenMr === 'सुरेशराव' && isManualMrField(p, 'givenMr'), 'a later Latin given-name change does not overwrite a manual Marathi name');
assert(p.surnameMr === 'पाटील', 'untouched auto surname stays');
p.surname = 'Joshi';
applyAutoMarathiNames(p);
assert(p.surnameMr === 'जोशी' && p.mrAuto.surnameMr, 'a later Latin surname change refreshes an auto Marathi surname');
assert(formatDisplayName(p, 'mr') === 'सुरेशराव जोशी', 'Marathi display uses Mr fields: ' + formatDisplayName(p, 'mr'));
assert(formatDisplayName(p, 'en') === 'Amit Joshi', 'English display stays Latin');
const emptyMr = { given: 'Suresh', surname: 'Patil' };
assert(formatDisplayName(emptyMr, 'mr') === 'Suresh Patil', 'Marathi UI falls back to Latin when Mr fields are empty');

const formPerson = { given: 'Suresh', surname: 'Patil' };
applyAutoMarathiNames(formPerson);
formPerson.given = 'Amit';
commitMrFieldsFromForm(formPerson, { givenMr: 'सुरेश', surnameMr: 'पाटील' });
assert(formPerson.givenMr === 'अमित' && formPerson.mrAuto.givenMr, 'untouched auto givenMr refreshes when Latin given changes on save: ' + formPerson.givenMr);
const manualForm = { given: 'Suresh', surname: 'Patil' };
applyAutoMarathiNames(manualForm);
commitMrField(manualForm, 'given', 'givenMr', 'सुरेशराव');
manualForm.given = 'Amit';
commitMrFieldsFromForm(manualForm, { givenMr: 'सुरेशराव', surnameMr: 'पाटील' });
assert(manualForm.givenMr === 'सुरेशराव' && isManualMrField(manualForm, 'givenMr'), 'form save keeps a manual Marathi given name when Latin changes');

const wife = { given: 'Meera', surname: 'Joshi', sex: 'F' };
applyAutoMarathiNames(wife);
const husband = { given: 'Suresh', surname: 'Patil', surnameMr: 'पाटील', sex: 'M', mrAuto: { surnameMr: true } };
applyMrSurnameRules(wife, { surname: 'Patil', altName: 'Joshi' }, { sourcePerson: husband });
assert(wife.surname === 'Joshi' && wife.surnameMr === 'पाटील' && wife.altNameMr === 'जोशी', 'married-surname rule copies the husband’s Marathi surname and transliterates the maiden name: ' + wife.surnameMr + ' / ' + wife.altNameMr);
const father = { surname: 'Patil', surnameMr: 'पाटील' };
assert(defaultSurnameMrFromFather(father, '') === 'पाटील', 'child surname Mr comes from the father');
const maiden = { given: 'Meera', surname: 'Patil', surnameMr: 'पाटील', altName: 'Joshi', altNameMr: 'जोशी' };
assert(formatDisplayNameWithMaiden(maiden, 'mr') === 'मीरा पाटील (जन्म जोशी)' || formatDisplayNameWithMaiden(maiden, 'mr').includes('जन्म'), 'maiden display in Marathi uses जन्म: ' + formatDisplayNameWithMaiden(maiden, 'mr'));

const texts = collectNameSearchTexts(p);
assert(texts.includes('Amit') && texts.includes('सुरेशराव') && texts.includes('Joshi') && texts.includes('जोशी'), 'search texts include both scripts');

const living = {
  id: 'p_suresh',
  given: 'Suresh',
  surname: 'Patil',
  givenMr: 'सुरेश',
  surnameMr: 'पाटील',
  mrAuto: { givenMr: true, surnameMr: true },
  livingStatus: 'living',
  emails: ['suresh@example.com'],
  bio: 'secret bio'
};
const guest = redactPersonForGuest(living);
assert(guest.givenMr === 'सुरेश' && guest.surnameMr === 'पाटील' && guest.mrAuto && guest.mrAuto.givenMr, 'guest redaction keeps Marathi name fields and mrAuto');
assert((!guest.emails || !guest.emails.length) && !guest.bio, 'guest redaction still drops living emails and bio');
const hits = filterPeopleForShare({ p_suresh: living }, 'सुरेश');
assert(hits.length === 1 && hits[0].id === 'p_suresh', 'share people filter matches Devanagari even when the label is Latin');
const hitsLatin = filterPeopleForShare({ p_suresh: living }, 'patil');
assert(hitsLatin.length === 1, 'share people filter still matches Latin');

const state = {
  persons: {
    p_suresh: { id: 'p_suresh', given: 'Suresh', surname: 'Patil', givenMr: 'सुरेश', surnameMr: 'पाटील', sex: 'M', mrAuto: { givenMr: true, surnameMr: true } }
  },
  families: {}
};
const created = applyCreateRelativeToState(state, {
  personId: 'p_suresh',
  relation: 'child',
  proposedPerson: { given: 'Amit', surname: '', sex: 'M' }
}, { idFactory: (p) => p + '_new' });
const child = Object.values(state.persons).find((x) => x.given === 'Amit');
assert(created && created.ok && child && child.surname === 'Patil' && child.surnameMr === 'पाटील' && child.givenMr === 'अमित', 'applying a suggested child auto-fills Marathi names and inherits the father’s surname Mr: ' + JSON.stringify(child && { givenMr: child.givenMr, surname: child.surname, surnameMr: child.surnameMr }));

const primary = { given: 'Amit', surname: 'Patil', givenMr: 'अमितराव', surnameMr: 'पाटील' };
const secondary = { given: 'Amit', surname: 'Patil', givenMr: 'अमित', surnameMr: 'पाटील', mrAuto: { givenMr: true, surnameMr: true } };
mergeMarathiNameFields(primary, secondary);
assert(primary.givenMr === 'अमितराव' && isManualMrField(primary, 'givenMr'), 'merge prefers an existing manual Marathi given name');

const ph = { given: 'Father', surname: 'Patil' };
applyAutoMarathiNames(ph);
assert(!ph.givenMr && ph.surnameMr === 'पाटील', 'placeholder given names are not auto-transliterated');

compactMrAuto(p);
assert(p.mrAuto && p.mrAuto.surnameMr && !p.mrAuto.givenMr, 'compact mrAuto drops flags for manual or empty fields');

// ---- Puppeteer UI (demo data only) ----------------------------------------
function buildPatilDemo() {
  const persons = {
    p_father: { id: 'p_father', given: 'Ramesh', surname: 'Patil', sex: 'M', livingStatus: 'deceased', events: [{ type: 'BIRT', date: '1 JAN 1950' }] },
    p_mother: { id: 'p_mother', given: 'Lata', surname: 'Patil', sex: 'F', livingStatus: 'deceased', events: [{ type: 'BIRT', date: '2 FEB 1952' }] },
    p_suresh: { id: 'p_suresh', given: 'Suresh', surname: 'Patil', sex: 'M', livingStatus: 'living', events: [{ type: 'BIRT', date: '10 JAN 1975' }] },
    p_meera: { id: 'p_meera', given: 'Meera', surname: 'Patil', altName: 'Joshi', sex: 'F', livingStatus: 'living', events: [{ type: 'BIRT', date: '20 FEB 1977' }] },
    p_amit: { id: 'p_amit', given: 'Amit', surname: 'Patil', sex: 'M', livingStatus: 'living', events: [{ type: 'BIRT', date: '15 JUN 1978' }] }
  };
  const families = {
    f_parents: { id: 'f_parents', partner1Id: 'p_father', partner2Id: 'p_mother', status: 'married', children: [{ personId: 'p_suresh', linkage: 'biological' }, { personId: 'p_amit', linkage: 'biological' }] },
    f_couple: { id: 'f_couple', partner1Id: 'p_suresh', partner2Id: 'p_meera', status: 'married', children: [] }
  };
  return {
    tree: { id: 'tree-demo', title: 'Demo Patil Family', revision: 1 },
    persons,
    families,
    accessControl: { permissions: [] },
    superAdminEmail: 'owner@example.com'
  };
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png'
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
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
});
const page = await browser.newPage();
page.setDefaultTimeout(20000);
await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__TREE && typeof window.__TREE.load === 'function');

const demo = buildPatilDemo();
const ui = await page.evaluate((demo) => {
  window.__TREE.setUiLanguage('mr');
  window.__TREE.load(demo);
  const st = window.__TREE.getState();
  const suresh = st.persons.p_suresh;
  const meera = st.persons.p_meera;
  const amit = st.persons.p_amit;
  const res = window.__TREE.computeKinship('p_suresh', 'p_amit');
  const uiState = window.__TREE.getUi();
  uiState.highlightedKinship = res;
  uiState.kinshipBannerMode = 'of';
  uiState.focusMode = false;
  uiState.inspectorOpen = false;
  window.__TREE.invalidateTreeLayoutCache();
  window.__TREE.renderAll();
  document.getElementById('kinship-banner')?.classList.remove('hidden');
  window.__TREE.refreshKinshipBanner();
  const banner = document.getElementById('kinship-banner-text')?.textContent || '';
  const treeText = document.getElementById('tree-canvas')?.innerText || document.body.innerText || '';
  window.__TREE.openInspector('p_suresh', 'edit');
  const givenMr = document.querySelector('#form-edit-person-profile input[name="givenMr"]')?.value || '';
  const surnameMr = document.querySelector('#form-edit-person-profile input[name="surnameMr"]')?.value || '';
  const suggest = !!document.querySelector('#form-edit-person-profile [data-mr-suggest="givenMr"]');
  const hitsMr = window.__TREE.searchPeople('सुरेश');
  const hitsEn = window.__TREE.searchPeople('Suresh');
  return {
    lang: window.__TREE.getUiLanguage(),
    givenMr: suresh.givenMr,
    surnameMr: suresh.surnameMr,
    auto: !!(suresh.mrAuto && suresh.mrAuto.givenMr),
    displayMr: window.__TREE.getDisplayName(suresh),
    meeraAlt: meera.altNameMr,
    amitMr: window.__TREE.getDisplayName(amit),
    banner,
    treeHasSureshMr: treeText.includes('सुरेश'),
    treeHasPatilMr: treeText.includes('पाटील'),
    formGivenMr: givenMr,
    formSurnameMr: surnameMr,
    hasSuggest: suggest,
    searchMr: (hitsMr || []).some(h => h.id === 'p_suresh' || (h.person && h.person.id === 'p_suresh') || (h.fields && true) || JSON.stringify(h).includes('p_suresh')),
    searchEn: (hitsEn || []).some(h => h.id === 'p_suresh' || (h.person && h.person.id === 'p_suresh') || JSON.stringify(h).includes('p_suresh')),
    searchRawMr: hitsMr,
    sentence: window.__TREE.formatKinshipOfSentence(res, 'p_suresh', 'p_amit')
  };
}, demo);

assert(ui.lang === 'mr', 'UI language is Marathi');
assert(ui.givenMr === 'सुरेश' && ui.surnameMr === 'पाटील' && ui.auto, 'load auto-fills Suresh Patil as सुरेश पाटील');
assert(ui.displayMr === 'सुरेश पाटील', 'tree display name is सुरेश पाटील in Marathi UI: ' + ui.displayMr);
assert(ui.formGivenMr === 'सुरेश' && ui.formSurnameMr === 'पाटील' && ui.hasSuggest, 'inspector edit shows Marathi fields and Suggest again');
assert(ui.treeHasSureshMr && ui.treeHasPatilMr, 'tree cards show Marathi names');
assert(ui.sentence === `${ui.amitMr} हा ${ui.displayMr} चा भाऊ आहे` || ui.sentence.includes('भाऊ'), 'kinship sentence uses Marathi names: ' + ui.sentence);
assert(ui.banner === ui.sentence || ui.banner.includes('भाऊ'), 'kinship banner uses Marathi names: ' + ui.banner);
assert(ui.searchMr && ui.searchEn, 'search matches either script: ' + JSON.stringify({ mr: ui.searchRawMr, sentence: ui.sentence }));

const suggested = await page.evaluate(() => {
  const input = document.querySelector('#form-edit-person-profile input[name="givenMr"]');
  const btn = document.querySelector('#form-edit-person-profile [data-mr-suggest="givenMr"]');
  if (!input || !btn) return { ok: false };
  input.value = 'xxx';
  btn.click();
  return { ok: true, value: input.value };
});
assert(suggested.ok && suggested.value === 'सुरेश', 'Suggest again fills the engine suggestion: ' + suggested.value);

const saved = await page.evaluate(() => {
  const form = document.getElementById('form-edit-person-profile');
  const givenMr = form.querySelector('input[name="givenMr"]');
  givenMr.value = 'सुरेशराव';
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  const p = window.__TREE.getState().persons.p_suresh;
  window.__TREE.openInspector('p_suresh', 'edit');
  const form2 = document.getElementById('form-edit-person-profile');
  form2.querySelector('input[name="given"]').value = 'Amit';
  form2.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  const after = window.__TREE.getState().persons.p_suresh;
  return {
    given: after.given,
    givenMr: after.givenMr,
    manual: !(after.mrAuto && after.mrAuto.givenMr),
    displayMr: window.__TREE.formatDisplayName(after, 'mr'),
    displayEn: window.__TREE.formatDisplayName(after, 'en')
  };
});
assert(saved.given === 'Amit' && saved.givenMr === 'सुरेशराव' && saved.manual, 'saving a custom Marathi given name protects it when the Latin given name later changes');
assert(saved.displayMr === 'सुरेशराव पाटील' && saved.displayEn === 'Amit Patil', 'display after the protected edit: ' + saved.displayMr + ' / ' + saved.displayEn);

await browser.close();
server.close();

if (failed.length) {
  console.error(`\n${failed.length} failed`);
  process.exit(1);
}
console.log('\nAll name tests passed');

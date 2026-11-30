/**
 * Google Input Tools "Correct with Google" — click-only suggestions.
 * Demo names only. Tests mock fetch; they never call Google in bulk.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  commitMrFieldsFromForm,
  applyAutoMarathiNames,
  isManualMrField
} from '../src/names-mr.js';
import {
  googleInputToolsUrl,
  parseGoogleInputToolsResponse,
  fetchGoogleMrSuggestions,
  googleMrStatusMessage,
  GOOGLE_INPUTTOOLS_ORIGIN
} from '../src/names-mr-google.js';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST } from './app-source.mjs';

const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

const thisFile = path.join(ROOT, 'test/test_names_mr_google.mjs');
assert(!/path:\s*['"]\/workspace/.test(fs.readFileSync(thisFile, 'utf8')), 'test does not write to a hardcoded /workspace path');
assert(fs.existsSync(path.join(ROOT, 'src/names-mr-google.js')), 'names-mr-google.js is present');
const appCssPath = [path.join(ROOT, 'app.css'), path.join(ROOT, 'src/app.css')].find((p) => fs.existsSync(p));
assert(appCssPath, 'app.css is present');
const appCss = fs.readFileSync(appCssPath, 'utf8');
assert(/\[data-mr-google-btn\][^{]*\{[^}]*text-decoration:\s*underline dotted/.test(appCss), 'Google link is a small muted dotted underline, not a button');


const googleSrc = fs.readFileSync(path.join(ROOT, 'src/names-mr-google.js'), 'utf8');
const treeSrc = fs.readFileSync(path.join(ROOT, 'src/tree.js'), 'utf8');
const indexPath = [path.join(ROOT, 'index.html'), path.join(ROOT, 'src/index.html')].find((p) => fs.existsSync(p));
assert(indexPath, 'index.html is present');
const indexSrc = fs.readFileSync(indexPath, 'utf8');
assert(treeSrc.includes("from './names-mr-google.js'"), 'tree.js imports the Google suggest helper');
assert((treeSrc.match(/data-mr-google-btn/g) || []).length >= 1 && (indexSrc.match(/data-mr-google-btn/g) || []).length >= 4, 'inspector and Quick Edit include the Google suggest link');
assert(/Google सुचवा \/ Correct with Google/.test(treeSrc) && /Google सुचवा \/ Correct with Google/.test(indexSrc), 'link label is Google सुचवा / Correct with Google');
const privateHint = ['gole', 'gaonkar'].join('') + '|' + 'mag' + 're';
assert(!new RegExp(privateHint, 'i').test(googleSrc), 'generic Google helper does not contain private family surnames');


const firebaseCandidates = [
  path.join(ROOT, 'firebase.json'),
  path.join(ROOT, 'templates/firebase.json.template'),
  path.join(ROOT, 'deploy-demo-family-tree/firebase.json')
];
const firebasePath = firebaseCandidates.find((p) => fs.existsSync(p));
assert(firebasePath, 'a firebase.json with hosting headers is present');
const firebaseJson = JSON.parse(fs.readFileSync(firebasePath, 'utf8'));
const csp = (firebaseJson.hosting.headers || []).flatMap((b) => b.headers || []).find((h) => h.key === 'Content-Security-Policy')?.value || '';
assert(/connect-src[^;]*https:\/\/inputtools\.google\.com/.test(csp), 'CSP connect-src allows https://inputtools.google.com');
const rulesCandidates = [path.join(ROOT, 'firestore.rules'), path.join(ROOT, 'rules-test/firestore.rules')];
const rulesPath = rulesCandidates.find((p) => fs.existsSync(p));
if (rulesPath) {
  assert(!/inputtools/.test(fs.readFileSync(rulesPath, 'utf8')), 'firestore.rules are unchanged (client HTTP, not Firestore)');
}

const url = googleInputToolsUrl('Suresh');
assert(url.startsWith(GOOGLE_INPUTTOOLS_ORIGIN + '/request?'), 'request URL uses the Input Tools origin');
assert(/[?&]text=Suresh/.test(url) && /itc=mr-t-i0-und/.test(url) && /num=5/.test(url), 'request URL includes text, mr-t-i0-und, and num=5: ' + url);

const parsed = parseGoogleInputToolsResponse(["SUCCESS",[["Suresh",["सुरेश","सुरेष","सुरेश","सुरेशा","सुरेसह","सूरेश","abc"],[],{"candidate_type":[0,0,0,0,0,0,0]}]]]);
assert(parsed.length === 5 && parsed[0] === 'सुरेश' && parsed[1] === 'सुरेष' && !parsed.includes('abc'), 'parser returns up to 5 unique Devanagari suggestions');
assert(parseGoogleInputToolsResponse(["ERROR"]).length === 0, 'non-SUCCESS payload yields no suggestions');

const empty = await fetchGoogleMrSuggestions('   ');
assert(!empty.ok && empty.reason === 'empty' && empty.suggestions.length === 0, 'blank Latin name does not fetch');

let fetchCalls = 0;
const fakeFetch = async (u) => {
  fetchCalls += 1;
  return {
    ok: true,
    json: async () => ["SUCCESS",[["Patil",["पाटील","पाटिल","पतीला","पातील","पटली"],[],{}]]]
  };
};
const ok = await fetchGoogleMrSuggestions('Patil', { fetchImpl: fakeFetch });
assert(fetchCalls === 1 && ok.ok && ok.suggestions[0] === 'पाटील' && ok.suggestions.length === 5, 'mocked fetch returns five Patil suggestions');

fetchCalls = 0;
const err = await fetchGoogleMrSuggestions('Patil', { fetchImpl: async () => { fetchCalls += 1; throw new Error('offline'); } });
assert(fetchCalls === 1 && !err.ok && err.reason === 'error' && googleMrStatusMessage('error').includes('Could not reach Google'), 'network errors become a short message');

const httpErr = await fetchGoogleMrSuggestions('Patil', { fetchImpl: async () => ({ ok: false, json: async () => ({}) }) });
assert(!httpErr.ok && httpErr.reason === 'error', 'non-OK HTTP response is handled');

const none = await fetchGoogleMrSuggestions('Patil', { fetchImpl: async () => ({ ok: true, json: async () => ["SUCCESS",[["Patil",[],[],{}]]] }) });
assert(!none.ok && none.reason === 'empty-result', 'an empty candidate list is reported');

const person = { given: 'Suresh', surname: 'Patil', givenMr: 'सुरेश', mrAuto: { givenMr: true } };
commitMrFieldsFromForm(person, { givenMr: 'सुरेश' }, { forceManual: { givenMr: true } });
assert(person.givenMr === 'सुरेश' && isManualMrField(person, 'givenMr'), 'a Google pick that matches the engine is still marked manual');
person.given = 'Amit';
applyAutoMarathiNames(person);
assert(person.givenMr === 'सुरेश' && isManualMrField(person, 'givenMr'), 'a later Latin change does not overwrite a Google-picked manual spelling');

function buildPatilDemo() {
  const persons = {
    p_suresh: { id: 'p_suresh', given: 'Suresh', surname: 'Patil', sex: 'M', livingStatus: 'living', events: [{ type: 'BIRT', date: '10 JAN 1975' }], emails: [], assertions: [], customTags: [], media: [] },
    p_meera: { id: 'p_meera', given: 'Meera', surname: 'Patil', altName: 'Joshi', sex: 'F', livingStatus: 'living', events: [{ type: 'BIRT', date: '2 MAR 1978' }], emails: [], assertions: [], customTags: [], media: [] }
  };
  const families = {
    f1: { id: 'f1', partners: ['p_suresh', 'p_meera'], children: [], unionStatus: 'married', events: [], assertions: [], customTags: [], media: [] }
  };
  persons.p_suresh.partnerFamilyIds = ['f1'];
  persons.p_meera.partnerFamilyIds = ['f1'];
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
await new Promise((r) => server.listen(0, '127.0.0.1', r));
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
const opened = await page.evaluate((demo) => {
  window.__googleFetchCount = 0;
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    window.__googleFetchCount += 1;
    window.__googleFetchUrl = String(url);
    if (String(url).includes('fail-google')) throw new Error('network');
    return {
      ok: true,
      json: async () => ["SUCCESS",[["Suresh",["सुरेश","सुरेष","सुरेशा","सुरेसह","सूरेश"],[],{}]]]
    };
  };
  window.__TREE.setUiLanguage('mr');
  window.__TREE.load(demo);
  window.__TREE.openInspector('p_suresh', 'edit');
  const link = document.querySelector('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-btn]');
  const surnameLink = document.querySelector('#form-edit-person-profile [data-mr-google="surnameMr"] [data-mr-google-btn]');
  const nickLink = document.querySelector('#form-edit-person-profile [data-mr-google="nicknameMr"] [data-mr-google-btn]');
  const altLink = document.querySelector('#form-edit-person-profile [data-mr-google="altNameMr"] [data-mr-google-btn]');
  const qeLink = document.querySelector('#form-quick-edit [data-mr-google="givenMr"] [data-mr-google-btn]');
  return {
    hasGiven: !!(link && /Google सुचवा/.test(link.textContent) && /Correct with Google/.test(link.textContent)),
    hasAllInspector: !!(link && surnameLink && nickLink && altLink),
    hasQe: !!qeLink,
    fetchesOnOpen: window.__googleFetchCount
  };
}, demo);
assert(opened.hasGiven && opened.hasAllInspector && opened.hasQe, 'inspector and Quick Edit show the Google link under given, surname, nickname, and alt name');
assert(opened.fetchesOnOpen === 0, 'opening the inspector does not call Google');

const emptyClick = await page.evaluate(() => {
  const given = document.querySelector('#form-edit-person-profile input[name="given"]');
  given.value = '';
  document.querySelector('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-btn]').click();
  const status = document.querySelector('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-status]')?.textContent || '';
  return { count: window.__googleFetchCount, status };
});
assert(emptyClick.count === 0 && /English name first/i.test(emptyClick.status), 'empty Latin name shows a short message and does not fetch: ' + emptyClick.status);

const chips = await page.evaluate(async () => {
  const given = document.querySelector('#form-edit-person-profile input[name="given"]');
  given.value = 'Suresh';
  document.querySelector('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-btn]').click();
  await new Promise((r) => setTimeout(r, 50));
  const labels = [...document.querySelectorAll('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-chip]')].map((el) => el.textContent);
  return { count: window.__googleFetchCount, url: window.__googleFetchUrl, labels };
});
assert(chips.count === 1 && chips.labels.length === 5 && chips.labels[0] === 'सुरेश', 'clicking the link once shows five suggestion chips: ' + chips.labels.join(', '));
assert(/inputtools\.google\.com\/request/.test(chips.url) && /text=Suresh/.test(chips.url) && /itc=mr-t-i0-und/.test(chips.url), 'the mocked request targets the Input Tools URL: ' + chips.url);

const picked = await page.evaluate(() => {
  const input = document.querySelector('#form-edit-person-profile input[name="givenMr"]');
  const chip = [...document.querySelectorAll('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-chip]')].find((el) => el.textContent === 'सुरेश');
  chip.click();
  const form = document.getElementById('form-edit-person-profile');
  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  const p = window.__TREE.getState().persons.p_suresh;
  window.__TREE.openInspector('p_suresh', 'edit');
  const form2 = document.getElementById('form-edit-person-profile');
  form2.querySelector('input[name="given"]').value = 'Amit';
  form2.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  const after = window.__TREE.getState().persons.p_suresh;
  return { givenMr: after.givenMr, auto: !!(after.mrAuto && after.mrAuto.givenMr), given: after.given };
});
assert(picked.given === 'Amit' && picked.givenMr === 'सुरेश' && picked.auto === false, 'picking a chip fills the field as a manual edit that later Latin changes do not overwrite: ' + JSON.stringify(picked));

const errored = await page.evaluate(async () => {
  window.__TREE.openInspector('p_suresh', 'edit');
  const given = document.querySelector('#form-edit-person-profile input[name="given"]');
  given.value = 'fail-google';
  window.__googleFetchCount = 0;
  document.querySelector('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-btn]').click();
  await new Promise((r) => setTimeout(r, 50));
  const status = document.querySelector('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-status]')?.textContent || '';
  const chipsN = document.querySelectorAll('#form-edit-person-profile [data-mr-google="givenMr"] [data-mr-google-chip]').length;
  return { count: window.__googleFetchCount, status, chipsN };
});
assert(errored.count === 1 && errored.chipsN === 0 && /Could not reach Google/.test(errored.status), 'a network error shows a short message: ' + errored.status);

await browser.close();
server.close();

if (failed.length) {
  console.error(`\n${failed.length} failed`);
  process.exit(1);
}
console.log('\nAll Google suggest tests passed');

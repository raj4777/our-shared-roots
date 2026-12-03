import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST, screenshotOutDir, keepScreenshot } from './app-source.mjs';

const SCREEN = path.join(ROOT, 'screenshots');
const OUT = screenshotOutDir();
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png'
};
fs.mkdirSync(SCREEN, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8') + '\n' + fs.readFileSync(path.join(ROOT, 'src/tree.js'), 'utf8');
assert(html.includes('id="modal-quick-edit"') && html.includes('openQuickEditModal'), 'Quick Edit modal and opener exist');
assert(html.includes('Exactly') && html.includes('Before') && html.includes('After') && html.includes('Circa') && html.includes('Unsure') && html.includes('Between') && html.includes('Free text'), 'date qualifier options are present');
assert(html.includes('Invite to join site') && html.includes('Open full edit panel'), 'invite and Open full edit panel are present');
assert(html.includes('id="modal-unsaved"') && html.includes('Discard unsaved changes?'), 'dirty-form confirm dialog exists');
assert(!/value=[\"']partner[\"']/.test(html) && !html.includes('Your wife') && !html.includes('WIFE:'), 'no partner status or gendered spouse labels');

assert(html.includes("prefix: 'qe-prefix'") && html.includes("suffix: 'qe-suffix'"), 'Prefix and Suffix remain on the full edit panel');
const inspFn = html.indexOf('function inspectorEditFormHtml');
const givenAt = html.indexOf("field('insp-given'", inspFn);
const extrasAt = html.indexOf('nameExtrasHtml({', inspFn);
assert(inspFn > -1 && givenAt > inspFn && extrasAt > givenAt, 'Prefix, Suffix and Nickname sit in the optional group below the one Given Name box');
assert(html.includes('id="qe-nickname"') && html.includes('for="qe-nickname"'), 'Quick Edit has a Nickname field');
assert(html.includes('name="qeLiving"') && html.includes('value="unknown"'), 'Quick Edit living radios include Unknown');

const fixture = {
  tree: { title: 'Quick Edit demo', id: 'demo', revision: 1 },
  persons: {
    p1: {
      id: 'p1', given: 'Alice', surname: 'Example', prefix: 'Dr.', nickname: 'Allie', sex: 'F', livingStatus: 'living',
      emails: ['alice.example@example.com'],
      events: [{ id: 'evb1', type: 'BIRT', date: '4 Jul 1977', place: 'Testville' }]
    },
    p2: {
      id: 'p2', given: 'Bob', surname: 'Example', sex: 'M', livingStatus: 'deceased',
      events: [
        { id: 'evb2', type: 'BIRT', date: 'BET ABT Jan 1970 AND 1972', place: '' },
        { id: 'evd2', type: 'DEAT', date: '2010', place: 'Testville', cause: 'Illness' },
        { id: 'evu2', type: 'BURI', date: '', place: 'Test Cemetery' }
      ]
    }
  },
  families: {
    f1: { id: 'f1', partner1Id: 'p1', partner2Id: 'p2', status: 'married', marriageDate: '12 Jun 1999', marriagePlace: 'Test Harbor' }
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
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage']
});
const page = await browser.newPage();
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => window.__TREE, { timeout: 15000 });

const dates = await page.evaluate(() => {
  const T = window.__TREE;
  const round = (s, expect) => ({ in: s, out: T.qeToDateString(T.dateStringToQe(s)), expect });
  return {
    exact: round('4 Jul 1977', 'Jul 4 1977'),
    before: round('BEF 1980', 'BEF 1980'),
    after: T.qeToDateString({ mode: 'AFT', year: 1990, month: '', day: '' }),
    circa: T.qeToDateString({ mode: 'ABT', year: 1977, month: 7, day: 4 }),
    unsure: T.qeToDateString({ mode: 'unsure', year: 1977, month: 7, day: 4 }),
    between: T.qeToDateString({
      mode: 'BET', startQ: 'ABT', year: 1970, month: 1, day: '',
      endQ: 'exact', endYear: 1972, endMonth: '', endDay: ''
    }),
    betweenParsed: T.dateStringToQe('BET ABT Jan 1970 AND BEF 1980'),
    free: T.qeToDateString({ mode: 'free', free: 'spring of 1962' })
  };
});
assert(dates.exact.out === 'Jul 4 1977', 'exact dates store without a qualifier (' + dates.exact.out + ')');
assert(dates.before.out === 'BEF 1980', 'Before stores as BEF');
assert(dates.after === 'AFT 1990', 'After stores as AFT');
assert(dates.circa === 'ABT Jul 4 1977', 'Circa stores as ABT');
assert(dates.unsure === 'ABT Jul 4 1977', 'Unsure aliases Circa/ABT');
assert(dates.between === 'BET ABT Jan 1970 AND 1972', 'Between stores BET … AND … with side qualifiers (' + dates.between + ')');
assert(dates.betweenParsed.mode === 'BET' && dates.betweenParsed.startQ === 'ABT' && dates.betweenParsed.endQ === 'BEF' && dates.betweenParsed.endYear === 1980, 'Between sides keep their own qualifiers');
assert(dates.free === 'spring of 1962', 'Free text stores the raw string');

const ui = await page.evaluate((state) => {
  const T = window.__TREE;
  T.load(state);
  T.setTestWrite?.(() => ({ ok: true }));
  T.openInspector('p1', 'profile');
  T.openQuickEditModal('p1');
  const modal = document.getElementById('modal-quick-edit');
  const given = document.getElementById('qe-given')?.value;
  const surname = document.getElementById('qe-surname')?.value;
  const nickname = document.getElementById('qe-nickname')?.value;
  const prefixInQe = document.getElementById('qe-prefix');
  const birthInQe = document.getElementById('qe-birth-date');
  const inspNick = document.getElementById('inspector-person-nickname');
  const inspCs = inspNick ? getComputedStyle(inspNick) : null;
  const cardNick = document.querySelector('[data-person-card="p1"] .card-nickname');
  const cardCs = cardNick ? getComputedStyle(cardNick) : null;
  const cardText = document.querySelector('[data-person-card="p1"]')?.innerText || '';
  const sex = document.querySelector('#form-quick-edit input[name="qeSex"]:checked')?.value;
  const living = document.querySelector('#form-quick-edit input[name="qeLiving"]:checked')?.value;
  const livingOpts = [...document.querySelectorAll('#form-quick-edit input[name="qeLiving"]')].map(i => i.value);
  const title = document.getElementById('qe-title')?.textContent;
  const card = modal.querySelector('.relative');
  const cardW = card ? Math.round(card.getBoundingClientRect().width) : 0;
  return {
    open: modal && !modal.classList.contains('hidden'),
    given, surname, nickname, prefixInQe: !!prefixInQe && modal.contains(prefixInQe), birthInQe: !!birthInQe && modal.contains(birthInQe),
    inspNick: inspNick?.textContent, inspNickHidden: inspNick?.classList.contains('hidden'), inspItalic: inspCs?.fontStyle, inspWeight: inspCs?.fontWeight, cardNick: cardNick?.textContent, cardItalic: cardCs?.fontStyle, cardWeight: cardCs?.fontWeight, cardText, sex, living, livingOpts, title, cardW
  };
}, fixture);

assert(ui.open && ui.title === 'Edit profile', 'modal opens as Edit profile');
assert(ui.given === 'Alice' && ui.surname === 'Example', 'name fills from the person');
assert(ui.nickname === 'Allie', 'nickname fills from the person');
assert(ui.prefixInQe === false && ui.birthInQe === false, 'slim Quick Edit no longer includes prefix or dates');
assert(ui.inspNick === '"Allie"' && ui.inspNickHidden === false, 'inspector shows the nickname in quotes under the name (' + ui.inspNick + ')');
assert(ui.inspItalic === 'italic' && (ui.inspWeight === 'normal' || ui.inspWeight === '400'), 'inspector nickname is italic and not bold (' + ui.inspItalic + '/' + ui.inspWeight + ')');
assert(ui.cardNick === '"Allie"', 'tree card shows the nickname in quotes (' + ui.cardNick + ')');
assert(ui.cardItalic === 'italic' && (ui.cardWeight === 'normal' || ui.cardWeight === '400'), 'tree-card nickname is italic and not bold (' + ui.cardItalic + '/' + ui.cardWeight + ')');
assert(ui.sex === 'F' && ui.living === 'living', 'existing sex and living radios are filled');
assert(ui.livingOpts.join(',') === 'living,deceased,unknown', 'Quick Edit living radios are Living, Deceased, and Unknown');
assert(ui.cardW <= 448, 'slim Quick Edit card is at most 28rem wide (' + ui.cardW + ')');

const shot1440 = path.join(OUT, 'quickedit-1440.png');
await page.screenshot({ path: shot1440, fullPage: false });
keepScreenshot(shot1440, 'quickedit-1440.png');
console.log('  wrote ' + shot1440);
const shot3g = path.join(OUT, 'phase3g-quickedit.png');
await page.screenshot({ path: shot3g, fullPage: false });
keepScreenshot(shot3g, 'phase3g-quickedit.png');
console.log('  wrote ' + shot3g);

const full = await page.evaluate(() => {
  const T = window.__TREE;
  T.closeQuickEditModal();
  T.openInspector('p1', 'edit');
  const form = document.getElementById('form-edit-person-profile');
  const prefix = document.getElementById('qe-prefix')?.value;
  const givenId = form?.querySelector('#insp-given')?.id;
  const givenFor = form?.querySelector('label[for="insp-given"]')?.getAttribute('for');
  const birthMode = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-mode]')?.value;
  const birthYear = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-year]')?.value;
  const place = document.getElementById('qe-birth-place')?.value;
  const email = document.getElementById('qe-email')?.value;
  const andHidden = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-and]')?.classList.contains('hidden');
  const deathHidden = document.getElementById('qe-death-fields')?.classList.contains('hidden');
  const spouseHead = document.querySelector('#qe-spouses .text-\\[11px\\]')?.textContent
    || document.querySelector('#qe-spouses')?.innerText || '';
  const statusOpts = [...document.querySelectorAll('[data-qe-union-status] option')].map(o => o.value);
  const panchang = document.querySelector('#qe-panchang [data-hindu-fields]') != null;
  const panchangBtn = document.querySelector('#qe-panchang .js-panchang-details') != null
    || document.querySelector('#qe-panchang [data-hindu-preview]') != null;
  const labelsMissing = [...form.querySelectorAll('input:not([type="hidden"]), select, textarea')].filter((el) => {
    if (!el.id) return true;
    return !form.querySelector(`label[for="${el.id}"]`) && !el.closest('label') && !el.closest('[data-qe-date]');
  }).map((el) => el.name || el.id);
  return {
    prefix, givenId, givenFor, birthMode, birthYear, place, email, andHidden, deathHidden,
    spouseHead, statusOpts, panchang, panchangBtn, labelsMissing
  };
});
assert(full.prefix === 'Dr.', 'full panel prefix fills from the person');
assert(full.givenId === 'insp-given' && full.givenFor === 'insp-given', 'inspector Edit labels use for/id');
assert(full.birthMode === 'exact' && String(full.birthYear) === '1977' && full.place === 'Testville', 'full panel birth date and place fill');
assert(full.email === 'alice.example@example.com', 'living people show the existing email on the full panel');
assert(full.andHidden === true, 'the And row is hidden until Between is chosen');
assert(full.deathHidden === true, 'death fields stay hidden while Living is selected');
assert(/Spouse/.test(full.spouseHead) && !/wife/i.test(full.spouseHead) && !/husband/i.test(full.spouseHead), 'spouse section uses a neutral label (' + full.spouseHead.slice(0, 80) + ')');
assert(full.statusOpts.join(',') === 'married,divorced,separated,widowed' && !full.statusOpts.includes('partner'), 'union status is married, divorced, separated, or widowed (no partner)');
assert(!full.panchang && !full.panchangBtn, 'panchang / Hindu date UI is not present in the generic app');

const betweenUi = await page.evaluate(() => {
  const mode = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-mode]');
  mode.value = 'BET';
  mode.dispatchEvent(new Event('change', { bubbles: true }));
  const andBox = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-and]');
  const startQ = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-start-q]');
  return {
    andHidden: andBox?.classList.contains('hidden'),
    startQHidden: startQ?.classList.contains('hidden'),
    andLabel: andBox?.innerText?.includes('And')
  };
});
assert(betweenUi.andHidden === false && betweenUi.andLabel === true && betweenUi.startQHidden === false, 'Between reveals an And row with its own qualifier');

const shotBetween = path.join(OUT, 'quickedit-between.png');
await page.screenshot({ path: shotBetween, fullPage: false });
keepScreenshot(shotBetween, 'quickedit-between.png');
console.log('  wrote ' + shotBetween);

const savedName = await page.evaluate(() => {
  const T = window.__TREE;
  T.closeQuickEditModal();
  T.closeInspector();
  T.openQuickEditModal('p1');
  document.getElementById('qe-given').value = 'Alicia';
  document.getElementById('qe-nickname').value = 'Ally';
  document.getElementById('form-quick-edit').requestSubmit();
  const p = T.getState().persons.p1;
  const beforeUndo = { given: p.given, nickname: p.nickname, date: (p.events || []).find(e => e.type === 'BIRT')?.date };
  T.undo();
  const p2 = T.getState().persons.p1;
  return {
    beforeUndo,
    afterUndo: { given: p2.given, nickname: p2.nickname, date: (p2.events || []).find(e => e.type === 'BIRT')?.date },
    modalClosed: document.getElementById('modal-quick-edit').classList.contains('hidden')
  };
});
assert(savedName.modalClosed, 'Save closes the modal');
assert(savedName.beforeUndo.given === 'Alicia' && savedName.beforeUndo.nickname === 'Ally', 'Save writes the slim identity fields');
assert(savedName.beforeUndo.date === '4 Jul 1977', 'slim Save leaves birth date untouched');
assert(savedName.afterUndo.given === 'Alice' && savedName.afterUndo.nickname === 'Allie', 'undo restores the nickname and given name');

const savedDate = await page.evaluate(() => {
  const T = window.__TREE;
  T.openInspector('p1', 'edit');
  const year2 = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-end-year]');
  const mode = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-mode]');
  mode.value = 'BET';
  mode.dispatchEvent(new Event('change', { bubbles: true }));
  year2.value = '1978';
  const startQ = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-start-q]');
  if (startQ) startQ.value = 'ABT';
  document.getElementById('form-edit-person-profile').requestSubmit();
  const p = T.getState().persons.p1;
  const birt = (p.events || []).find(e => e.type === 'BIRT');
  const beforeUndo = { date: birt?.date, given: p.given };
  T.undo();
  const p2 = T.getState().persons.p1;
  const birt2 = (p2.events || []).find(e => e.type === 'BIRT');
  return { beforeUndo, afterUndo: { date: birt2?.date, given: p2.given } };
});
assert(/^BET /.test(savedDate.beforeUndo.date) && /1978/.test(savedDate.beforeUndo.date), 'full panel saves a Between date atomically (' + savedDate.beforeUndo.date + ')');
assert(savedDate.afterUndo.date === '4 Jul 1977', 'undo restores the birth date from the full panel');

const more = await page.evaluate(() => {
  const T = window.__TREE;
  T.openQuickEditModal('p1');
  document.getElementById('qe-given').value = 'CarriedAlice';
  document.getElementById('btn-qe-more').click();
  const ui = T.getUi();
  const form = document.getElementById('form-edit-person-profile');
  const nick = form && form.querySelector('[name="nickname"]');
  const given = form && form.querySelector('[name="given"]');
  const unsaved = document.getElementById('modal-unsaved');
  return {
    modalClosed: document.getElementById('modal-quick-edit').classList.contains('hidden'),
    inspectorOpen: ui.inspectorOpen,
    tab: ui.inspectorTab,
    hasForm: !!form,
    nickValue: nick && nick.value,
    givenValue: given && given.value,
    givenBeforeNick: !!(form && form.innerHTML.indexOf('Given Name') < form.innerHTML.indexOf('Nickname')),
    hasBirth: !!(form && form.querySelector('[data-qe-date="birth"]')),
    hasUnions: !!(form && form.querySelector('#qe-spouses')),
    confirmOpen: !!(unsaved && !unsaved.classList.contains('hidden')),
    storedGiven: T.getState().persons.p1.given
  };
});
assert(more.modalClosed && more.inspectorOpen && more.tab === 'edit' && more.hasForm, 'Open full edit panel closes the modal and opens the Inspector edit form');
assert(more.givenValue === 'CarriedAlice' && more.storedGiven === 'Alice', 'typed values are carried into the full panel without being saved first (value=' + more.givenValue + ', stored=' + more.storedGiven + ', confirm=' + more.confirmOpen + ')');
assert(more.nickValue === 'Allie' && more.givenBeforeNick, 'detailed form has Nickname after Given Name / Surname (value=' + more.nickValue + ')');
assert(more.hasBirth && more.hasUnions, 'full panel still exposes dates and unions');

await page.evaluate(() => { window.__TREE.closeQuickEditModal(); window.__TREE.closeInspector(); });

await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
const mobile = await page.evaluate(() => {
  const T = window.__TREE;
  T.closeQuickEditModal();
  T.openQuickEditModal('p2');
  const modal = document.getElementById('modal-quick-edit');
  const card = modal.querySelector('.relative');
  const r = card.getBoundingClientRect();
  const living = document.querySelector('#form-quick-edit input[name="qeLiving"]:checked')?.value;
  return {
    overflow: r.left < -1 || r.top < -1 || r.right > 391 || r.bottom > 845,
    rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
    living
  };
});
assert(mobile.living === 'deceased', 'deceased people open Quick Edit with Deceased selected');
assert(!mobile.overflow, 'modal stays in the 390px viewport (' + JSON.stringify(mobile.rect) + ')');

const deceasedFull = await page.evaluate(() => {
  const T = window.__TREE;
  T.closeQuickEditModal();
  T.openInspector('p2', 'edit');
  const deathHidden = document.getElementById('qe-death-fields')?.classList.contains('hidden');
  const livingHidden = document.getElementById('qe-living-fields')?.classList.contains('hidden');
  const cause = document.getElementById('qe-death-cause')?.value;
  const burial = document.getElementById('qe-burial-place')?.value;
  const birthMode = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-mode]')?.value;
  const andHidden = document.querySelector('#form-edit-person-profile [data-qe-date="birth"] [data-qe-and]')?.classList.contains('hidden');
  return { deathHidden, livingHidden, cause, burial, birthMode, andHidden };
});
assert(deceasedFull.deathHidden === false && deceasedFull.livingHidden === true, 'deceased people show death fields, not email, on the full panel');
assert(deceasedFull.cause === 'Illness' && deceasedFull.burial === 'Test Cemetery', 'death cause and burial fill');
assert(deceasedFull.birthMode === 'BET' && deceasedFull.andHidden === false, 'an existing Between date opens with the And row');

const lock = await page.evaluate(() => {
  const T = window.__TREE;
  T.closeQuickEditModal();
  const calls = [];
  T.setEditLockManager({
    watch() { calls.push('watch'); },
    stop() { calls.push('stop'); },
    lockFor() { return null; },
    async acquire(id) { calls.push('acquire:' + id); return { ok: true }; },
    release(id) { calls.push('release:' + id); }
  });
  T.openQuickEditModal('p1');
  return calls.slice();
});
assert(lock.includes('acquire:p1'), 'opening Quick Edit calls the edit-lock acquire helper (' + lock.join(',') + ')');

await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 1 });
const cardShotPrep = await page.evaluate(() => {
  const T = window.__TREE;
  T.closeQuickEditModal?.();
  document.getElementById('btn-close-inspector')?.click();
  document.getElementById('toast-banner')?.classList.add('hidden');
  T.fitTreeToScreen?.();
});
await new Promise(r => setTimeout(r, 200));
const shotCards = path.join(OUT, 'phase3g-cards.png');
await page.screenshot({ path: shotCards, fullPage: false });
keepScreenshot(shotCards, 'phase3g-cards.png');
console.log('  wrote ' + shotCards);


const inviteBuilt = await page.evaluate(() => {
  const T = window.__TREE;
  const msg = T.buildTreeInviteMessage({
    siteTitle: 'Demo Tree',
    inviteeFirstName: 'Alice',
    inviterName: 'Sam Example',
    appUrl: 'http://127.0.0.1:1234'
  });
  const url = T.buildGmailComposeUrl('alice.example@example.com', msg.subject, msg.body);
  const parsed = new URL(url);
  return {
    subject: msg.subject,
    body: msg.body,
    href: url,
    host: parsed.hostname + parsed.pathname,
    view: parsed.searchParams.get('view'),
    fs: parsed.searchParams.get('fs'),
    to: parsed.searchParams.get('to'),
    su: parsed.searchParams.get('su'),
    bodyParam: parsed.searchParams.get('body')
  };
});
assert(inviteBuilt.subject === 'Join our family tree on Demo Tree', 'invite subject uses the site title (' + inviteBuilt.subject + ')');
assert(inviteBuilt.body === [
  'Dear Alice,',
  '',
  'Sam Example has invited you to view and contribute to our family tree on Demo Tree.',
  '',
  'Open this link to get started:',
  'http://127.0.0.1:1234',
  '',
  'Sign in with Google using the email address this invitation was sent to. If you cannot sign in, ask the person who invited you to confirm that your email is on the access list.',
  '',
  'Sam Example'
].join('\n'), 'invite body matches the standard template');
assert(inviteBuilt.host === 'mail.google.com/mail/' && inviteBuilt.view === 'cm' && inviteBuilt.fs === '1', 'Gmail compose URL uses view=cm and fs=1');
assert(inviteBuilt.to === 'alice.example@example.com' && inviteBuilt.su === inviteBuilt.subject && inviteBuilt.bodyParam === inviteBuilt.body, 'Gmail compose URL encodes to, su, and body');
assert(inviteBuilt.href.startsWith('https://mail.google.com/mail/?'), 'Gmail compose URL is https and not fetched');

const inviteClick = await page.evaluate(() => {
  const T = window.__TREE;
  T.closeQuickEditModal();
  T.openInspector('p1', 'edit');
  const opened = [];
  const origOpen = window.open;
  window.open = (url, name, feats) => { opened.push({ url, name, feats }); return { closed: false }; };
  document.getElementById('btn-qe-invite').click();
  window.open = origOpen;
  const url = opened[0] && opened[0].url;
  let parsed = null;
  try { parsed = url ? new URL(url) : null; } catch (e) {}
  return {
    count: opened.length,
    name: opened[0] && opened[0].name,
    to: parsed && parsed.searchParams.get('to'),
    su: parsed && parsed.searchParams.get('su'),
    view: parsed && parsed.searchParams.get('view'),
    hrefStart: url && url.slice(0, 40),
    emailSaved: (T.getState().persons.p1.emails || []).includes('alice.example@example.com')
  };
});
assert(inviteClick.count === 1 && inviteClick.name === '_blank' && inviteClick.view === 'cm' && inviteClick.to === 'alice.example@example.com', 'Invite button opens a Gmail compose tab for the invitee (' + inviteClick.hrefStart + ')');
assert(/Join our family tree on /.test(inviteClick.su || ''), 'Invite button subject comes from the template (' + inviteClick.su + ')');
assert(inviteClick.emailSaved, 'Invite button still saves the email on the person');

const inviteFallback = await page.evaluate(() => {
  const T = window.__TREE;
  const clicked = [];
  const origOpen = window.open;
  const origCreate = document.createElement.bind(document);
  window.open = () => null;
  document.createElement = (tag) => {
    const el = origCreate(tag);
    if (String(tag).toLowerCase() === 'a') {
      const origClick = el.click.bind(el);
      el.click = () => { clicked.push(el.href); };
    }
    return el;
  };
  const result = T.openTreeInviteCompose({
    to: 'bob.example@example.com',
    inviteeFirstName: 'Bob',
    inviterName: 'Sam Example',
    siteTitle: 'Demo Tree',
    appUrl: 'http://127.0.0.1:1234'
  });
  window.open = origOpen;
  document.createElement = origCreate;
  return { usedGmail: result.usedGmail, mailto: result.mailtoUrl, clicked: clicked[0] || '' };
});
assert(inviteFallback.usedGmail === false && inviteFallback.clicked.startsWith('mailto:') && inviteFallback.clicked === inviteFallback.mailto, 'a blocked popup falls back to a mailto: draft');


// Unknown living status must survive a Quick Edit Save.
const unknownStatus = await page.evaluate(() => {
  const T = window.__TREE;
  const st = T.getState();
  st.persons.p3 = {
    id: 'p3', given: 'Cara', surname: 'Example', sex: 'F', livingStatus: 'unknown', events: []
  };
  T.invalidateTreeLayoutCache();
  T.renderAll();
  T.closeQuickEditModal();
  T.openQuickEditModal('p3');
  const before = document.querySelector('#form-quick-edit input[name="qeLiving"]:checked')?.value;
  document.getElementById('form-quick-edit').requestSubmit();
  T.openQuickEditModal('p3');
  const after = document.querySelector('#form-quick-edit input[name="qeLiving"]:checked')?.value;
  return { before, after, stored: T.getState().persons.p3.livingStatus };
});
assert(unknownStatus.before === 'unknown' && unknownStatus.after === 'unknown' && unknownStatus.stored === 'unknown', 'unknown living status stays unknown after Save (' + JSON.stringify(unknownStatus) + ')');

// Dirty-form guard: Cancel shows confirm; Keep editing stays; Discard closes without saving.
const dirty = await page.evaluate(async () => {
  const T = window.__TREE;
  T.closeQuickEditModal();
  T.openQuickEditModal('p1');
  const original = T.getState().persons.p1.given;
  document.getElementById('qe-given').value = 'DirtyName';
  document.getElementById('btn-qe-cancel').click();
  await Promise.resolve();
  const unsaved = document.getElementById('modal-unsaved');
  const confirmShown = !!(unsaved && !unsaved.classList.contains('hidden'));
  document.getElementById('unsaved-keep').click();
  await Promise.resolve();
  const stayedOpen = !document.getElementById('modal-quick-edit').classList.contains('hidden');
  const stillTyped = document.getElementById('qe-given')?.value;
  document.getElementById('btn-qe-cancel').click();
  await Promise.resolve();
  document.getElementById('unsaved-discard').click();
  await Promise.resolve();
  const closed = document.getElementById('modal-quick-edit').classList.contains('hidden');
  return { confirmShown, stayedOpen, stillTyped, closed, stored: T.getState().persons.p1.given, original };
});
assert(dirty.confirmShown && dirty.stayedOpen && dirty.stillTyped === 'DirtyName', 'dirty Cancel asks to Keep editing and preserves typed values (' + JSON.stringify(dirty) + ')');
assert(dirty.closed && dirty.stored === dirty.original, 'Discard closes Quick Edit without saving');

assert(errs.length === 0, 'no page errors (' + errs.join(' | ') + ')');

await browser.close();
server.close();
if (failed.length) {
  console.log('FAILED ' + failed.length);
  process.exit(1);
}
console.log('All quick-edit checks passed');

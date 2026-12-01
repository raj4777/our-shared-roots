// BOT-28: share-link access log. Pure helpers, the recorder (throttle, geolocation,
// no raw IP, no token), the CSP, the guest hook in the tree page, and the
// Super Admin "Link visits" card. Demo data only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST } from './app-source.mjs';
import * as SC from '../src/share-core.js';
import * as AL from '../src/access-log-core.js';

const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); } else console.log('  ok    ' + msg);
}
const read = (...rels) => { for (const r of rels) { const p = path.join(ROOT, r); if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8'); } throw new Error('missing ' + rels.join(' or ')); };
const sha6 = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 6);
const TOKEN = SC.generateShareToken(), TOKEN_OLD = SC.generateShareToken();
const IP = '203.0.113.77';
const subtle = crypto.webcrypto.subtle;

// ------------------------------------------------------------------ link id
assert(await AL.shareLinkId(TOKEN, subtle) === sha6(TOKEN) && /^[0-9a-f]{6}$/.test(sha6(TOKEN)), 'link id is the first 6 hex characters of SHA-256(token)');
assert(await AL.shareLinkId('', subtle) === '' && await AL.shareLinkId(null, subtle) === '', 'no token gives no link id');
assert(sha6(TOKEN) !== sha6(TOKEN_OLD), 'two different tokens get different link ids');

// --------------------------------------------------------------- user agent
const UA = {
  chromeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  edgeWin: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
  safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  chromeAndroidTablet: 'Mozilla/5.0 (Linux; Android 13; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
  safariMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
  crIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.0.0 Mobile/15E148 Safari/604.1',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  ipadDesktopMode: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
};
const S = (ua, o) => AL.summariseUserAgent(ua, o);
const eq = (a, b) => a.browser === b[0] && a.os === b[1] && a.device === b[2];
assert(eq(S(UA.chromeWin), ['Chrome', 'Windows', 'Desktop']), 'UA: Chrome on Windows desktop');
assert(eq(S(UA.edgeWin), ['Edge', 'Windows', 'Desktop']), 'UA: Edge is not reported as Chrome');
assert(eq(S(UA.safariIphone), ['Safari', 'iOS', 'Mobile']), 'UA: Safari on iPhone');
assert(eq(S(UA.chromeAndroid), ['Chrome', 'Android', 'Mobile']), 'UA: Chrome on an Android phone');
assert(eq(S(UA.chromeAndroidTablet), ['Chrome', 'Android', 'Tablet']), 'UA: an Android device without "Mobile" is a tablet');
assert(eq(S(UA.firefoxLinux), ['Firefox', 'Linux', 'Desktop']), 'UA: Firefox on Linux');
assert(eq(S(UA.safariMac), ['Safari', 'macOS', 'Desktop']), 'UA: Safari on a Mac');
assert(eq(S(UA.crIos), ['Chrome', 'iOS', 'Mobile']), 'UA: Chrome on iOS');
assert(eq(S(UA.samsung), ['Samsung Internet', 'Android', 'Mobile']), 'UA: Samsung Internet');
assert(eq(S(UA.ipadDesktopMode, { maxTouchPoints: 5 }), ['Safari', 'iPadOS', 'Tablet']), 'UA: an iPad in desktop mode (touch points) is an iPad');
assert(eq(S(''), ['Other', 'Other', 'Desktop']) && eq(S(undefined), ['Other', 'Other', 'Desktop']), 'UA: empty user agent is summarised safely');
assert(!/\d/.test(Object.values(S(UA.chromeWin)).join('')), 'UA summary carries no version numbers');

// ---------------------------------------------------------------- geo clean
assert(JSON.stringify(AL.sanitizeGeo({ city: 'Pune', region: 'Maharashtra', country: 'India', ip: IP })) === JSON.stringify({ city: 'Pune', region: 'Maharashtra', country: 'India' }), 'sanitizeGeo keeps only city, region and country');
assert(AL.sanitizeGeo({ city: IP, region: '', country: 'India' }).city === 'Unknown', 'an IPv4 address in a place field is dropped');
assert(AL.sanitizeGeo({ city: '2001:db8::1', region: 'x', country: 'y' }).city === 'Unknown', 'an IPv6 address in a place field is dropped');
assert(AL.sanitizeGeo({ city: 'Near ' + IP }).city === 'Unknown', 'a place field that embeds an IP address is dropped');
assert(JSON.stringify(AL.sanitizeGeo(null)) === JSON.stringify({ city: 'Unknown', region: 'Unknown', country: 'Unknown' }) && JSON.stringify(AL.sanitizeGeo({})) === JSON.stringify(AL.sanitizeGeo(null)), 'no location gives "Unknown" for all three');
assert(AL.sanitizeGeo({ city: 'A'.repeat(500), region: '<b>x</b>', country: 'India' }).city.length <= 80 && !/[<>]/.test(AL.sanitizeGeo({ region: '<b>x</b>' }).region), 'place text is clipped and stripped of markup');
assert(AL.sanitizeGeo({ city: 'Pune' }).region === 'Unknown', 'a missing part is "Unknown"');

// ---------------------------------------------------------- geo lookup (fake fetch)
const jsonRes = (obj, ok = true, status = 200) => ({ ok, status, json: async () => obj });
const geoJs = { ip: IP, city: 'Pune', region: 'Maharashtra', country: 'India', latitude: '18.5', longitude: '73.8', organization: 'AS0 Demo' };
{
  const calls = [];
  const g1 = await AL.lookupApproxLocation({ fetchFn: async (u) => { calls.push(u); return jsonRes(geoJs); } });
  assert(g1.city === 'Pune' && g1.region === 'Maharashtra' && g1.country === 'India' && Object.keys(g1).join() === 'city,region,country', 'the first service answers: city, region and country only');
  assert(calls.length === 1 && calls[0] === 'https://get.geojs.io/v1/ip/geo.json' && calls.every(u => u.startsWith('https://')), 'the lookup uses HTTPS and stops after the first answer');
  assert(!JSON.stringify(g1).includes(IP) && !JSON.stringify(g1).includes('18.5'), 'the raw IP and coordinates never leave the lookup');
  const calls2 = [];
  const g2 = await AL.lookupApproxLocation({ fetchFn: async (u) => { calls2.push(u); return u.includes('geojs') ? jsonRes({}, false, 500) : jsonRes({ success: true, ip: IP, city: 'Mumbai', region: 'Maharashtra', country: 'India' }); } });
  assert(g2.city === 'Mumbai' && calls2.length === 2 && calls2[1] === 'https://ipwho.is/', 'when the first service fails the fallback service answers');
  const g3 = await AL.lookupApproxLocation({ fetchFn: async () => { throw new Error('offline'); } });
  assert(g3.city === 'Unknown' && g3.region === 'Unknown' && g3.country === 'Unknown', 'when every service fails the location is "Unknown"');
  const g4 = await AL.lookupApproxLocation({ fetchFn: async (u) => u.includes('geojs') ? jsonRes({ ip: IP }) : jsonRes({ success: false, message: 'limit', ip: IP }) });
  assert(g4.city === 'Unknown', 'answers without any place are treated as a failure');
  const t0 = Date.now();
  const g5 = await AL.lookupApproxLocation({ timeoutMs: 120, fetchFn: () => new Promise(() => {}) });
  assert(g5.city === 'Unknown' && Date.now() - t0 < 1500, 'a hanging lookup gives up after the timeout (' + (Date.now() - t0) + ' ms for two services)');
  assert((await AL.lookupApproxLocation({ fetchFn: null })).city === 'Unknown', 'no fetch available gives "Unknown"');
}

// -------------------------------------------------------------- entry builder
{
  const e = AL.buildAccessEntry({ uid: 'uid-1', isAnonymous: true, displayName: 'Ignored Name', email: '', linkId: sha6(TOKEN), ua: S(UA.chromeWin), geo: { ...geoJs } });
  assert(Object.keys(e).sort().join() === AL.ACCESS_LOG_FIELDS.filter(k => k !== 'createdAt').sort().join(), 'entry has exactly the whitelisted fields (createdAt is added by the server)');
  assert(e.isAnonymous === true && e.name === '' && e.email === '' && e.linkLive === true, 'an anonymous visitor has no name or email');
  assert(!JSON.stringify(e).includes(TOKEN) && !JSON.stringify(e).includes(IP), 'the entry holds neither the token nor the IP');
  const g = AL.buildAccessEntry({ uid: 'uid-2', isAnonymous: false, displayName: 'Asha Brook', email: 'Asha.Brook@Example.com', linkId: sha6(TOKEN), ua: S(UA.safariMac), geo: { city: 'Pune' } });
  assert(g.email === 'asha.brook@example.com' && g.name === 'Asha Brook' && g.isAnonymous === false && g.region === 'Unknown', 'a Google visitor keeps name and lower-cased email; missing place parts are "Unknown"');
  const sneaky = AL.buildAccessEntry({ uid: 'u', isAnonymous: true, displayName: 'X', email: 'a@b.co', linkId: 'zzzzzz', ua: {}, geo: {} });
  assert(sneaky.isAnonymous === false && sneaky.linkId === '', 'an entry with an email is never anonymous; a malformed link id is blanked');
  const long = AL.buildAccessEntry({ uid: 'u', isAnonymous: false, displayName: 'N'.repeat(400), email: 'e@x.co', linkId: sha6(TOKEN), ua: { browser: 'B'.repeat(200), os: 'O'.repeat(200), device: 'D'.repeat(200) }, geo: {} });
  assert(long.name.length <= 100 && long.browser.length <= 40 && long.os.length <= 40 && long.device.length <= 20, 'long values are clipped to the sizes the rules allow');
}

// ------------------------------------------------------------ recorder + throttle
{
  const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), raw: m }; };
  const mkStore = () => { const s = { rows: [], fail: null, async logVisit(entry) { if (s.fail) throw s.fail; s.rows.push(entry); return 'id-' + s.rows.length; } }; return s; };
  let geoCalls = 0;
  const fetchFn = async () => { geoCalls += 1; return jsonRes(geoJs); };
  const nav = { userAgent: UA.chromeAndroid, maxTouchPoints: 5 };
  const base = (o) => ({ fetchFn, nav, subtle, ...o });
  const store = mkStore(), storage = mem();
  const user = { uid: 'uid-anon-1', isAnonymous: true, email: null, displayName: null };
  const t0 = 1_700_000_000_000;
  const r1 = await AL.recordShareVisit(base({ store, user, token: TOKEN, storage, now: t0 }));
  assert(r1.status === 'logged' && store.rows.length === 1 && geoCalls === 1, 'first visit writes one entry after one location lookup');
  assert(store.rows[0].browser === 'Chrome' && store.rows[0].os === 'Android' && store.rows[0].device === 'Mobile' && store.rows[0].city === 'Pune' && store.rows[0].linkId === sha6(TOKEN) && store.rows[0].uid === 'uid-anon-1', 'the entry has the device, place, link id and uid');
  const r2 = await AL.recordShareVisit(base({ store, user, token: TOKEN, storage, now: t0 + 5 * 60 * 1000 }));
  assert(r2.status === 'throttled' && store.rows.length === 1 && geoCalls === 1, 'a reload 5 minutes later adds no entry and does no lookup');
  const r3 = await AL.recordShareVisit(base({ store, user, token: TOKEN, storage, now: t0 + 29 * 60 * 1000 }));
  assert(r3.status === 'throttled' && store.rows.length === 1, 'still throttled at 29 minutes');
  const r4 = await AL.recordShareVisit(base({ store, user, token: TOKEN, storage, now: t0 + 31 * 60 * 1000 }));
  assert(r4.status === 'logged' && store.rows.length === 2 && geoCalls === 2, 'a visit after 30 minutes is a new session');
  const r5 = await AL.recordShareVisit(base({ store, user: { ...user, uid: 'uid-anon-2' }, token: TOKEN, storage, now: t0 + 32 * 60 * 1000 }));
  assert(r5.status === 'logged' && store.rows.length === 3, 'a different visitor (uid) is logged');
  const r6 = await AL.recordShareVisit(base({ store, user, token: TOKEN_OLD, storage, now: t0 + 32 * 60 * 1000 }));
  assert(r6.status === 'logged' && store.rows.length === 4 && store.rows[3].linkId === sha6(TOKEN_OLD), 'the same visitor on a different link is logged with that link id');
  const g = { ...user, email: 'Asha.Brook@example.com', displayName: 'Asha Brook', isAnonymous: false };
  const r7 = await AL.recordShareVisit(base({ store, user: g, token: TOKEN, storage, now: t0 + 33 * 60 * 1000 }));
  assert(r7.status === 'logged' && store.rows[4].email === 'asha.brook@example.com' && store.rows[4].name === 'Asha Brook', 'signing in with Google after an anonymous visit is logged with the name and email');
  const r8 = await AL.recordShareVisit(base({ store, user: g, token: TOKEN, storage, now: t0 + 34 * 60 * 1000 }));
  assert(r8.status === 'throttled' && store.rows.length === 5, 'a reload as that Google user is throttled');
  assert(!JSON.stringify(store.rows).includes(TOKEN) && !JSON.stringify(store.rows).includes(TOKEN_OLD) && !JSON.stringify(store.rows).includes(IP), 'no stored row contains a token or the IP');
  assert(!storage.raw.get(AL.ACCESS_LOG_STORAGE_KEY).includes(TOKEN), 'the throttle record does not hold the token either');

  // concurrent calls (two tabs racing inside one page) log once
  const store2 = mkStore(), storage2 = mem();
  const both = await Promise.all([1, 2, 3].map(() => AL.recordShareVisit(base({ store: store2, user, token: TOKEN, storage: storage2, now: t0 }))));
  assert(store2.rows.length === 1 && both.filter(r => r.status === 'logged').length === 1, 'three simultaneous calls write one entry');

  // failures
  const store3 = mkStore(), storage3 = mem();
  store3.fail = Object.assign(new Error('boom'), { code: 'unavailable' });
  const f1 = await AL.recordShareVisit(base({ store: store3, user, token: TOKEN, storage: storage3, now: t0 }));
  store3.fail = null;
  const f2 = await AL.recordShareVisit(base({ store: store3, user, token: TOKEN, storage: storage3, now: t0 + 1000 }));
  assert(f1.status === 'error' && f2.status === 'logged' && store3.rows.length === 1, 'a failed write does not use up the throttle: the next load tries again');
  const store4 = mkStore(), storage4 = mem();
  store4.fail = Object.assign(new Error('denied'), { code: 'permission-denied' });
  await AL.recordShareVisit(base({ store: store4, user, token: TOKEN, storage: storage4, now: t0 }));
  const callsBefore = geoCalls;
  const f3 = await AL.recordShareVisit(base({ store: store4, user, token: TOKEN, storage: storage4, now: t0 + 1000 }));
  assert(f3.status === 'throttled' && geoCalls === callsBefore, 'permission-denied (rules not deployed yet) is not retried on every reload');
  assert((await AL.recordShareVisit({ user, token: TOKEN, storage: mem(), subtle })).status === 'skipped', 'no store: skipped, no error');
  assert((await AL.recordShareVisit(base({ store, user: null, token: TOKEN, storage: mem() }))).status === 'skipped' && (await AL.recordShareVisit(base({ store, user, token: '', storage: mem() }))).status === 'skipped', 'no user or no token: skipped');
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert((await AL.recordShareVisit(base({ store: mkStore(), user: { ...user, uid: 'u-ls' }, token: TOKEN, storage: broken, now: t0 }))).status === 'logged', 'blocked localStorage still records (and never throws)');
  const slow = { logVisit: () => new Promise(() => {}) };
  assert(typeof AL.recordShareVisit(base({ store: slow, user: { ...user, uid: 'u-hang' }, token: TOKEN, storage: mem(), now: t0 })).then === 'function', 'recordShareVisit returns a promise the caller does not have to await');

  // Node 21+ exposes globalThis.navigator as a getter (often userAgent "Node.js/…") with
  // no setter, so `globalThis.navigator = {…}` does not take effect. The app is fine: the
  // tree page runs in the visitor's browser, and tests can pass `nav`. Prove both the
  // getter and an explicit Windows UA, without depending on the host OS.
  {
    const store0 = mkStore(), storage0 = mem();
    const r0 = await AL.recordShareVisit({ store: store0, user: { ...user, uid: 'uid-node-nav' }, token: TOKEN, storage: storage0, now: t0, fetchFn, subtle });
    const nodeUa = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    assert(r0.status === 'logged' && r0.entry.browser && r0.entry.os && r0.entry.device, 'with no nav argument, Node\'s global navigator (if any) is read safely (ua=' + JSON.stringify(nodeUa) + ', summarised ' + [r0.entry.browser, r0.entry.os, r0.entry.device].join(' / ') + ')');
    if (/Node\.js/i.test(nodeUa)) {
      assert(r0.entry.browser === 'Other' && r0.entry.os === 'Other' && r0.entry.device === 'Desktop', 'Node\'s own user agent is summarised as Other / Other / Desktop');
    }
    const prev = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const stub = { userAgent: UA.chromeWin, maxTouchPoints: 0 };
    try {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, enumerable: true, get() { return stub; } });
      let assigned = true;
      try { globalThis.navigator = { userAgent: UA.safariMac, maxTouchPoints: 0 }; } catch (e) { assigned = false; }
      assert(navigator.userAgent === UA.chromeWin, 'Object.defineProperty replaces Node\'s getter-style navigator; a plain assignment does not (assigned=' + assigned + ')');
      const storeN = mkStore(), storageN = mem();
      const rNav = await AL.recordShareVisit({ store: storeN, user: { ...user, uid: 'uid-win-nav' }, token: TOKEN, storage: storageN, now: t0, fetchFn, subtle });
      assert(rNav.status === 'logged' && rNav.entry.browser === 'Chrome' && rNav.entry.os === 'Windows' && rNav.entry.device === 'Desktop', 'with no nav argument, a stubbed Windows Chrome navigator is summarised as Chrome / Windows / Desktop (got ' + [rNav.entry.browser, rNav.entry.os, rNav.entry.device].join(' / ') + ')');
    } finally {
      if (prev) Object.defineProperty(globalThis, 'navigator', prev);
      else delete globalThis.navigator;
    }
  }
}

// -------------------------------------------------------------- viewer helpers
{
  const cur = sha6(TOKEN), old = sha6(TOKEN_OLD);
  const rows = [
    { id: 'a', createdAt: { toDate: () => new Date('2026-11-30T10:00:00Z') }, name: '', email: '', isAnonymous: true, linkId: cur, city: 'Pune', region: 'Maharashtra', country: 'India', browser: 'Chrome', os: 'Android', device: 'Mobile' },
    { id: 'b', createdAt: { seconds: 1796000000, nanoseconds: 0 }, name: 'Asha Brook', email: 'asha.brook@example.com', isAnonymous: false, linkId: cur, city: 'Unknown', region: 'Unknown', country: 'Unknown', browser: 'Safari', os: 'macOS', device: 'Desktop' },
    { id: 'c', createdAt: new Date('2026-10-01T10:00:00Z'), name: '', email: '', isAnonymous: true, linkId: old, city: 'Mumbai', region: 'Maharashtra', country: 'India', browser: 'Firefox', os: 'Linux', device: 'Desktop' }
  ];
  assert(AL.visitTime(rows[0].createdAt) instanceof Date && AL.visitTime(rows[1].createdAt).getTime() === 1796000000000 && AL.visitTime(rows[2].createdAt) instanceof Date && AL.visitTime(null) === null, 'visit time reads Timestamps, {seconds}, Dates and a pending (null) time');
  assert(AL.visitLocation(rows[0]) === 'Pune, Maharashtra, India' && AL.visitLocation(rows[1]) === 'Unknown', 'location text is "city, region, country" or Unknown');
  assert(AL.visitDevice(rows[0]) === 'Chrome · Android · Mobile', 'device text is browser, OS and type');
  const f = (o) => AL.filterVisits(rows, { currentLinkId: cur, ...o }).map(r => r.id).join('');
  assert(f({}) === 'abc' && f({ link: 'current' }) === 'ab' && f({ link: 'old' }) === 'c', 'the link filter separates current and old links');
  assert(f({ query: 'asha' }) === 'b' && f({ query: 'PUNE' }) === 'a' && f({ query: 'firefox linux' }) === 'c' && f({ query: old }) === 'c' && f({ query: 'maharashtra' }) === 'ac', 'search matches name, email, place, device and link id, any case');
  assert(f({ query: 'anonymous visitor' }) === 'ac' && f({ query: 'zzz' }) === '', 'search finds anonymous visitors and returns nothing for a miss');
  assert(f({ query: 'asha', link: 'old' }) === '', 'search and link filter combine');
  assert(AL.isCurrentLink(rows[0], cur) && !AL.isCurrentLink(rows[2], cur) && !AL.isCurrentLink(rows[0], ''), 'a row is "current" only when its link id equals the current link id');
}

// ------------------------------------------------------------ static checks
{
  const core = read('src/access-log-core.js');
  assert(!/^\s*import\s/m.test(core), 'access-log-core.js has no imports (loads in both pages and in tests)');
  assert(!/\bip\s*:\s*j\./i.test(core) && !/fetch\([^)]*\)[^;]*ip/i.test(core) && /parse: \(j\) =>/.test(core), 'the service parsers copy place fields only');
  assert(typeof SC.createShareStore === 'function', 'share-core still builds the store');
  const store = SC.createShareStore(() => 'db', {
    collection: (db, name) => ({ name }), addDoc: async (c, d) => { store.__added = { c, d }; return { id: 'new-id' }; }, serverTimestamp: () => 'SERVER_TS',
    query: (...a) => a, orderBy: (...a) => ['orderBy', ...a], limit: n => ['limit', n], getDocs: async () => ({ docs: [{ id: 'z', data: () => ({ linkId: 'abcdef' }), ref: 'ref-z' }] }),
    writeBatch: () => { const b = { n: 0, delete() { b.n += 1; }, commit: async () => { store.__batches = (store.__batches || 0) + 1; } }; return b; }, doc: () => ({}), getDoc: async () => ({}), setDoc: async () => {}, deleteDoc: async () => {}, updateDoc: async () => {}
  });
  const id = await store.logVisit({ uid: 'u', linkId: 'abcdef' });
  assert(id === 'new-id' && store.__added.c.name === 'shareAccessLog' && store.__added.d.createdAt === 'SERVER_TS' && store.__added.d.linkId === 'abcdef', 'logVisit adds to shareAccessLog with a server timestamp');
  const list = await store.listVisits();
  assert(list.length === 1 && list[0].id === 'z' && list[0].linkId === 'abcdef', 'listVisits returns entries with their ids');
  let rounds = 0;
  const store5 = SC.createShareStore(() => 'db', { collection: (d, n) => n, query: (c) => c, limit: n => n, getDocs: async () => (rounds++ < 2 ? { docs: [{ ref: 1 }, { ref: 2 }] } : { docs: [] }), writeBatch: () => ({ delete() {}, commit: async () => {} }), doc: () => ({}), serverTimestamp: () => 1 });
  assert(await store5.clearVisits() === 4, 'clearVisits deletes in batches until the log is empty');
  const tree = read('src/tree.js');
  const calls = tree.match(/recordShareVisit\(/g) || [];
  const guestFn = tree.slice(tree.indexOf('async function enterGuestView'), tree.indexOf('function applyGuestState'));
  assert(calls.length === 1 && guestFn.includes('recordShareVisit(') && guestFn.indexOf('claimToken') < guestFn.indexOf('recordShareVisit('), 'the tree page records a visit only inside enterGuestView, after the link claim succeeds');
  assert(!/await\s+recordShareVisit/.test(tree) && /void recordShareVisit/.test(tree), 'the visit is recorded fire-and-forget (never delays the guest view)');
  const csp = (JSON.parse(read(fs.existsSync(path.join(ROOT, 'firebase.json')) ? 'firebase.json' : 'templates/firebase.json.template').replace(/__[A-Z_]+__/g, 'x')).hosting.headers || []).flatMap(h => h.headers || []).find(h => h.key === 'Content-Security-Policy');
  const cs = (csp && csp.value.match(/connect-src[^;]*/) || [''])[0];
  assert(/https:\/\/get\.geojs\.io\b/.test(cs) && /https:\/\/ipwho\.is\b/.test(cs), 'CSP connect-src allows the two location services');
  assert(!/script-src[^;]*(geojs|ipwho)/.test(csp.value), 'the location hosts are not allowed as script sources');
  const swSrc = fs.existsSync(path.join(ROOT, 'static/sw.js')) ? read('static/sw.js') : '';
  assert(/url\.origin !== self\.location\.origin\) return/.test(swSrc), 'the service worker leaves cross-origin requests (the location lookup) alone');
}

// ----------------------------------------------------------------- pages
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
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
const SA = 'owner@example.com';
const fixture = {
  tree: { id: 'demo', title: 'Brook Family', revision: 2, centralPersonId: 'p1' },
  superAdminEmail: SA,
  persons: {
    p1: { id: 'p1', given: 'Asha', surname: 'Brook', sex: 'F', livingStatus: 'living', emails: [], events: [{ id: 'e1', type: 'BIRT', date: '1980', place: 'Pune' }] },
    p2: { id: 'p2', given: 'Ravi', surname: 'Patil', sex: 'M', livingStatus: 'living', emails: [], events: [{ id: 'e2', type: 'BIRT', date: '1978', place: 'Nashik' }] }
  },
  families: { f1: { id: 'f1', partner1Id: 'p2', partner2Id: 'p1', status: 'married', children: [] } },
  accessControl: { permissions: [{ id: 'perm_super_admin', email: SA, role: 'super_admin' }, { id: 'a', email: 'admin@example.com', role: 'admin' }], auditLog: [] },
  changeEvents: [], changeSequence: 1
};

// --- tree page: only share-link visitors trigger the lookup
{
  const page = await browser.newPage();
  page.on('pageerror', e => errs.push('tree: ' + String(e)));
  const geoHits = [];
  let geoMode = 'ok';
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = req.url();
    if (/get\.geojs\.io|ipwho\.is/.test(u)) {
      geoHits.push(u);
      const cors = { 'access-control-allow-origin': '*' };
      if (u.includes('geojs')) {
        if (geoMode === 'ok') return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(geoJs) });
        return req.respond({ status: 500, contentType: 'application/json', headers: cors, body: '{}' });
      }
      if (geoMode === 'fallback') return req.respond({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ success: true, ip: IP, city: 'Nashik', region: 'Maharashtra', country: 'India' }) });
      return req.respond({ status: 500, contentType: 'application/json', headers: cors, body: '{}' });
    }
    req.continue();
  });
  await page.setUserAgent(UA.chromeWin);
  await page.setViewport({ width: 1280, height: 860 });
  await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__TREE && window.__TREE.setShareStore, { timeout: 15000 });
  await page.evaluate(() => {
    const F = window.__fake = { logged: [], claims: 0, guestDoc: null, failLog: false };
    window.__TREE.setShareStore({
      async claimToken() { F.claims += 1; },
      async loadGuestView() { return F.guestDoc; },
      async logVisit(entry) { if (F.failLog) throw Object.assign(new Error('x'), { code: 'unavailable' }); F.logged.push(JSON.parse(JSON.stringify(entry))); return 'id-' + F.logged.length; },
      async listSuggestions() { return []; }
    });
  });
  // a family editor opening the tree normally: no lookup, no log
  await page.evaluate((fx) => { window.__TREE.load(fx); }, fixture);
  await new Promise(r => setTimeout(r, 400));
  assert(geoHits.length === 0, 'a normal signed-in editor view makes no location lookup');
  assert((await page.evaluate(() => window.__fake.logged.length)) === 0, 'a normal signed-in editor view writes no access log entry');

  const guestDoc = SC.buildGuestDocFields(fixture, { updatedAt: 'x', updatedByEmail: SA, updatedByUid: 'u' });
  await page.evaluate((doc) => { localStorage.clear(); window.__fake.guestDoc = doc; }, guestDoc);
  const visit = (user, token) => page.evaluate(async (u, t) => { await window.__TREE.enterGuestView(u, t); await new Promise(r => setTimeout(r, 700)); return { logged: window.__fake.logged.slice(), claims: window.__fake.claims }; }, user, token);
  const v1 = await visit({ uid: 'demo-anon-1', isAnonymous: true, email: null, displayName: null }, TOKEN);
  assert(v1.logged.length === 1 && geoHits.length === 1, 'a share-link visit logs one entry after one location lookup');
  const e1 = v1.logged[0];
  assert(e1.city === 'Pune' && e1.region === 'Maharashtra' && e1.country === 'India' && e1.isAnonymous === true && e1.email === '' && e1.uid === 'demo-anon-1' && e1.linkId === sha6(TOKEN), 'entry: approximate place, anonymous, uid and link id');
  assert(e1.browser === 'Chrome' && e1.os === 'Windows' && e1.device === 'Desktop', 'entry: browser, OS and device come from the page\'s fixed Windows Chrome user agent (got ' + [e1.browser, e1.os, e1.device].join(' / ') + ')');
  assert(!JSON.stringify(e1).includes(IP) && !JSON.stringify(e1).includes(TOKEN) && Object.keys(e1).every(k => AL.ACCESS_LOG_FIELDS.includes(k)), 'entry: no IP, no token, only whitelisted fields');
  const v2 = await visit({ uid: 'demo-anon-1', isAnonymous: true, email: null, displayName: null }, TOKEN);
  assert(v2.logged.length === 1 && v2.claims === 2 && geoHits.length === 1, 'a reload (second guest entry) adds no entry and makes no second lookup');
  const v3 = await visit({ uid: 'demo-google-1', isAnonymous: false, email: 'Asha.Brook@example.com', displayName: 'Asha Brook' }, TOKEN);
  assert(v3.logged.length === 2 && v3.logged[1].email === 'asha.brook@example.com' && v3.logged[1].name === 'Asha Brook' && v3.logged[1].isAnonymous === false, 'a Google visitor is logged with name and email');
  geoMode = 'fallback';
  const v4 = await visit({ uid: 'demo-anon-2', isAnonymous: true }, TOKEN);
  assert(v4.logged.length === 3 && v4.logged[2].city === 'Nashik' && geoHits.some(u => u.includes('ipwho.is')), 'when the first service fails the fallback gives the place');
  geoMode = 'down';
  const v5 = await visit({ uid: 'demo-anon-3', isAnonymous: true }, TOKEN);
  assert(v5.logged.length === 4 && v5.logged[3].city === 'Unknown' && v5.logged[3].region === 'Unknown' && v5.logged[3].country === 'Unknown', 'when both services fail the place is "Unknown" and the visit is still logged');
  assert((await page.evaluate(() => window.__TREE.getState().centralPersonId)), 'the guest view still opens normally');
  await page.evaluate(() => { localStorage.clear(); window.__fake.failLog = true; });
  const v6 = await visit({ uid: 'demo-anon-4', isAnonymous: true }, TOKEN);
  assert(v6.logged.length === 4, 'a failing log write is swallowed (the guest view is not affected)');
  await page.close();
}

// --- admin page: Link visits card
{
  const page = await browser.newPage();
  page.on('pageerror', e => errs.push('admin: ' + String(e)));
  await page.setViewport({ width: 1280, height: 1100 });
  await page.goto(`http://127.0.0.1:${PORT}/admin.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => window.__ADMIN && typeof window.__ADMIN.installTestSession === 'function', { timeout: 20000 });
  const cur = sha6(TOKEN), old = sha6(TOKEN_OLD);
  await page.evaluate((cur, old, token) => {
    const ts = (iso) => ({ toDate: () => new Date(iso) });
    const F = window.__fake = { calls: [], config: { token, active: true, focusPersonId: '' }, visits: [
      { id: 'v1', createdAt: ts('2026-11-30T09:15:00+04:00'), uid: 'demo-1', isAnonymous: true, name: '', email: '', linkId: cur, linkLive: true, browser: 'Chrome', os: 'Android', device: 'Mobile', city: 'Pune', region: 'Maharashtra', country: 'India' },
      { id: 'v2', createdAt: ts('2026-11-29T18:40:00+04:00'), uid: 'demo-2', isAnonymous: false, name: 'Asha Brook', email: 'asha.brook@example.com', linkId: cur, linkLive: true, browser: 'Safari', os: 'macOS', device: 'Desktop', city: 'Nashik', region: 'Maharashtra', country: 'India' },
      { id: 'v3', createdAt: ts('2026-11-20T11:05:00+04:00'), uid: 'demo-3', isAnonymous: true, name: '', email: '', linkId: old, linkLive: true, browser: 'Firefox', os: 'Linux', device: 'Desktop', city: 'Unknown', region: 'Unknown', country: 'Unknown' }
    ], listError: null, cleared: 0 };
    window.__ADMIN.setShareStore({
      async loadConfig() { return F.config; },
      async rotate(a) { F.calls.push(['rotate', a]); F.config = { token: a.newToken, active: a.active, focusPersonId: a.focusPersonId || '' }; },
      async publishGuestView() {},
      async guestViewExists() { return true; },
      async listSuggestions() { return []; },
      async listVisits(max) { F.calls.push(['listVisits', max]); if (F.listError) throw F.listError; return F.visits.slice(0, max); },
      async clearVisits() { F.calls.push(['clearVisits']); F.cleared = F.visits.length; F.visits = []; return F.cleared; }
    });
    window.__ADMIN.setTestWrite(async () => ({ ok: true }));
  }, cur, old, TOKEN);
  await page.evaluate((fx, cur, old) => {
    window.__ADMIN.installTestSession({ email: 'owner@example.com', uid: 'uid-owner', state: fx });
    window.__ADMIN.setAdminTab('sharing');
  }, fixture, cur, old);
  await page.evaluate(async () => { await window.__ADMIN.refreshSharingTab(); });
  await new Promise(r => setTimeout(r, 500));
  const info = () => page.evaluate(() => {
    const rows = [...document.querySelectorAll('#share-visits-list li')].map(li => ({ text: li.innerText.replace(/\s+/g, ' ').trim(), badge: li.querySelector('[data-visit-badge]')?.getAttribute('data-visit-badge') }));
    return { hidden: document.getElementById('share-visits-card').classList.contains('hidden'), rows, count: document.getElementById('share-visits-count').textContent, empty: document.getElementById('share-visits-empty').textContent, emptyHidden: document.getElementById('share-visits-empty').classList.contains('hidden'), note: document.getElementById('share-visits-note').textContent, noteHidden: document.getElementById('share-visits-note').classList.contains('hidden'), linkId: document.getElementById('share-link-id').textContent, heading: document.getElementById('share-visits-heading').innerText, calls: window.__fake.calls.slice(), clearDisabled: document.getElementById('btn-share-visits-clear').disabled };
  });
  let s = await info();
  assert(!s.hidden && s.count === '3' && s.rows.length === 3, 'Super Admin sees the Link visits card with 3 rows');
  assert(s.calls.some(c => c[0] === 'listVisits' && c[1] === 200), 'the card asks for at most 200 entries');
  assert(s.linkId === cur, 'the share card shows the current link id (' + s.linkId + ')');
  assert(/Anonymous visitor/.test(s.rows[0].text) && /Pune, Maharashtra, India/.test(s.rows[0].text) && /Chrome · Android · Mobile/.test(s.rows[0].text) && s.rows[0].text.includes(cur) && s.rows[0].badge === 'current', 'row 1: anonymous visitor, place, device, link id, "current" badge');
  assert(/Asha Brook/.test(s.rows[1].text) && /asha\.brook@example\.com/.test(s.rows[1].text) && /Nashik/.test(s.rows[1].text), 'row 2: Google name and email');
  assert(/Unknown/.test(s.rows[2].text) && s.rows[2].text.includes(old) && s.rows[2].badge === 'old', 'row 3: unknown place and an "old link" badge');
  assert(/2026|Nov/.test(s.rows[0].text) && /\d{1,2}:\d{2}/.test(s.rows[0].text), 'rows show a local date and time');
  await page.type('#share-visits-search', 'asha');
  s = await info();
  assert(s.rows.length === 1 && /Asha Brook/.test(s.rows[0].text) && s.count === '1 / 3', 'searching narrows the list ("1 / 3")');
  await page.$eval('#share-visits-search', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.select('#share-visits-filter', 'old');
  s = await info();
  assert(s.rows.length === 1 && s.rows[0].badge === 'old', 'the "Old links" filter shows only old-link visits');
  await page.select('#share-visits-filter', 'current');
  s = await info();
  assert(s.rows.length === 2 && s.rows.every(r => r.badge === 'current'), 'the "Current link" filter shows only current-link visits');
  await page.select('#share-visits-filter', 'all');
  await page.$eval('#share-visits-search', el => { el.value = 'nobody-here'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  s = await info();
  assert(s.rows.length === 0 && !s.emptyHidden && /No visits match/.test(s.empty), 'no match shows a message');
  await page.$eval('#share-visits-search', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });

  // regenerate through the real flow: the link id changes, every existing row becomes "old link"
  await page.evaluate(async () => { await window.__ADMIN.regenerateShareLink(); });
  await new Promise(r => setTimeout(r, 400));
  s = await info();
  const newTok = await page.evaluate(() => window.__ADMIN.shareConfig().token);
  assert(newTok && newTok !== TOKEN && s.linkId === sha6(newTok) && s.linkId !== cur, 'after regenerating, the share card shows the new link id (' + s.linkId + ')');
  assert(s.rows.length === 3 && s.rows.every(r => r.badge === 'old'), 'after regenerating, every earlier visit reads "old link"');
  await page.evaluate((t) => { window.__fake.config = { token: t, active: true, focusPersonId: '' }; return window.__ADMIN.refreshSharingTab(); }, TOKEN);
  await new Promise(r => setTimeout(r, 400));
  s = await info();
  assert(s.linkId === cur && s.rows.filter(r => r.badge === 'current').length === 2, 'back on the original link the "current" badges return');

  // translations (private build only: the generic admin page is English only)
  const hasI18n = await page.evaluate(() => typeof window.__ADMIN.setUiLanguage === 'function');
  if (hasI18n) {
    await page.evaluate(() => window.__ADMIN.setUiLanguage('hi'));
    await new Promise(r => setTimeout(r, 300));
    s = await info();
    assert(/लिंक विज़िट/.test(s.heading) && /अज्ञात विज़िटर/.test(s.rows[0].text) && s.rows[0].badge === 'current' && /मौजूदा/.test(s.rows[0].text), 'Hindi: heading, "Anonymous visitor" and the badge are translated');
    await page.evaluate(() => window.__ADMIN.setUiLanguage('mr'));
    await new Promise(r => setTimeout(r, 300));
    s = await info();
    assert(/लिंक भेटी/.test(s.heading) && /अनामिक अभ्यागत/.test(s.rows[0].text) && /सध्याची/.test(s.rows[0].text), 'Marathi: heading, "Anonymous visitor" and the badge are translated');
    await page.evaluate(() => window.__ADMIN.setUiLanguage('en'));
    await new Promise(r => setTimeout(r, 300));
  }

  // clear log
  await page.click('#btn-share-visits-clear');
  await new Promise(r => setTimeout(r, 200));
  const modal = await page.evaluate(() => ({ open: window.__ADMIN.confirmOpen(), desc: window.__ADMIN.confirmDesc(), calls: window.__fake.calls.filter(c => c[0] === 'clearVisits').length }));
  assert(modal.open && /permanently deletes every recorded visit/.test(modal.desc) && modal.calls === 0, 'Clear log opens a confirm dialog and deletes nothing yet');
  await page.click('#btn-exec-confirm-modal');
  await new Promise(r => setTimeout(r, 500));
  s = await info();
  assert(s.calls.filter(c => c[0] === 'clearVisits').length === 1 && s.rows.length === 0 && s.count === '0' && /No visits recorded yet/.test(s.empty) && s.clearDisabled, 'confirming clears the log and shows the empty state');
  assert(/cleared/i.test(await page.evaluate(() => window.__ADMIN.toastText())), 'a toast confirms the log was cleared');

  // denied (rules not deployed yet) and non-Super-Admin
  await page.evaluate(async () => { window.__fake.listError = Object.assign(new Error('denied'), { code: 'permission-denied' }); await window.__ADMIN.loadVisits(); });
  s = await info();
  assert(!s.noteHidden && /Access denied/.test(s.note) && /deploy/i.test(s.note), 'permission-denied shows a hint to deploy the Firestore rules');
  await page.evaluate((fx) => { window.__fake.listError = null; window.__ADMIN.installTestSession({ email: 'admin@example.com', uid: 'uid-admin', state: fx }); window.__ADMIN.setAdminTab('sharing'); window.__ADMIN.renderVisits(); }, fixture);
  await new Promise(r => setTimeout(r, 300));
  s = await info();
  assert(s.hidden, 'an Admin who is not the Super Admin does not see the Link visits card');
  await page.close();
}

await browser.close();
server.close();
if (errs.length) { console.log('Page errors:\n' + errs.join('\n')); failed.push('page errors: ' + errs.length); }
console.log(failed.length ? `\n${failed.length} FAILED` : '\nAll access log tests passed');
process.exit(failed.length ? 1 : 0);

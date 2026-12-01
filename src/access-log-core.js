// Share-link access log (BOT-28): pure helpers plus the visit recorder.
// No imports, so both pages and the unit tests can load it directly.
//
// Collection: shareAccessLog/{autoId}, append-only (see firestore.rules).
// One entry per visit session of a share-link visitor (anonymous or a Google
// account that is not on the family lists). Normal signed-in editors never
// reach this code.
//
// An entry holds ONLY these fields:
//   createdAt   server time (set by the store, checked by the rules)
//   uid         the visitor's Firebase uid
//   isAnonymous true for an anonymous visitor
//   name        Google display name, or ''
//   email       Google email (lower-case), or ''
//   linkId      first 6 hex characters of SHA-256(token): a short, non-secret id
//   linkLive    true: the visitor held a live link when the entry was written
//   browser, os, device   summary of the user agent, no versions
//   city, region, country approximate place from the visitor's IP, or "Unknown"
// The token and the IP address are never stored.

export const ACCESS_LOG_COLLECTION = 'shareAccessLog';
export const ACCESS_LOG_LIMIT = 200;
export const ACCESS_LOG_THROTTLE_MS = 30 * 60 * 1000;
export const ACCESS_LOG_STORAGE_KEY = 'osr_share_visit_v1';
export const GEO_TIMEOUT_MS = 3000;
export const UNKNOWN = 'Unknown';
export const ACCESS_LOG_FIELDS = ['createdAt', 'uid', 'isAnonymous', 'name', 'email', 'linkId', 'linkLive', 'browser', 'os', 'device', 'city', 'region', 'country'];
export const ACCESS_LOG_MAX = { name: 100, email: 254, browser: 40, os: 40, device: 20, city: 80, region: 80, country: 80 };

// Free, key-less, HTTPS, CORS-enabled IP lookups. The first one that answers
// wins. Each parser copies city, region and country only, so the IP address in
// the response is dropped on the spot. Keep these hosts in the CSP connect-src.
export const GEO_SERVICES = [
  {
    id: 'geojs',
    url: 'https://get.geojs.io/v1/ip/geo.json',
    parse: (j) => (j && typeof j === 'object' ? { city: j.city, region: j.region, country: j.country } : null)
  },
  {
    id: 'ipwho',
    url: 'https://ipwho.is/',
    parse: (j) => (j && typeof j === 'object' && j.success !== false ? { city: j.city, region: j.region, country: j.country } : null)
  }
];

// ------------------------------------------------------------------ link id
export async function shareLinkId(token, subtle) {
  try {
    const sub = subtle || (globalThis.crypto && globalThis.crypto.subtle);
    if (!sub || typeof token !== 'string' || !token) return '';
    const buf = await sub.digest('SHA-256', new TextEncoder().encode(token));
    return Array.from(new Uint8Array(buf)).slice(0, 3).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch (e) { return ''; }
}

// -------------------------------------------------------------- user agent
// Browser + OS + device type, no version numbers.
export function summariseUserAgent(ua, { maxTouchPoints = 0 } = {}) {
  const s = String(ua || '');
  let browser = 'Other';
  if (/FBAN|FBAV/i.test(s)) browser = 'Facebook app';
  else if (/Instagram/i.test(s)) browser = 'Instagram app';
  else if (/Line\//i.test(s)) browser = 'LINE app';
  else if (/EdgA?\/|Edg\/|EdgiOS\//.test(s)) browser = 'Edge';
  else if (/OPR\/|OPiOS\/|Opera/.test(s)) browser = 'Opera';
  else if (/SamsungBrowser\//.test(s)) browser = 'Samsung Internet';
  else if (/UCBrowser\//.test(s)) browser = 'UC Browser';
  else if (/Firefox\/|FxiOS\//.test(s)) browser = 'Firefox';
  else if (/Chrome\/|CriOS\//.test(s)) browser = 'Chrome';
  else if (/Safari\//.test(s) && /Version\//.test(s)) browser = 'Safari';
  else if (/Safari\//.test(s)) browser = 'Safari';

  let os = 'Other';
  if (/Windows Phone/i.test(s)) os = 'Windows Phone';
  else if (/Windows/i.test(s)) os = 'Windows';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/iPhone|iPod/.test(s)) os = 'iOS';
  else if (/iPad/.test(s)) os = 'iPadOS';
  else if (/CrOS/.test(s)) os = 'ChromeOS';
  else if (/Macintosh|Mac OS X/.test(s)) os = maxTouchPoints > 1 ? 'iPadOS' : 'macOS';
  else if (/Linux|X11/.test(s)) os = 'Linux';

  let device = 'Desktop';
  if (/iPad|Tablet/i.test(s) || os === 'iPadOS' || (/Android/i.test(s) && !/Mobile/i.test(s))) device = 'Tablet';
  else if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(s)) device = 'Mobile';
  return { browser, os, device };
}

// ------------------------------------------------------------------ location
function looksLikeIp(v) {
  const s = String(v);
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(s) || /^[0-9a-f]{0,4}(:[0-9a-f]{0,4}){2,7}$/i.test(s) || /\b\d{1,3}(\.\d{1,3}){3}\b/.test(s);
}

export function cleanPlace(v, max = ACCESS_LOG_MAX.city) {
  if (typeof v !== 'string') return '';
  const s = v.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  if (!s || looksLikeIp(s)) return '';
  return s;
}

// The only shape that ever leaves this module for the database.
export function sanitizeGeo(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const city = cleanPlace(r.city, ACCESS_LOG_MAX.city);
  const region = cleanPlace(r.region, ACCESS_LOG_MAX.region);
  const country = cleanPlace(r.country, ACCESS_LOG_MAX.country);
  if (!city && !region && !country) return { city: UNKNOWN, region: UNKNOWN, country: UNKNOWN };
  return { city: city || UNKNOWN, region: region || UNKNOWN, country: country || UNKNOWN };
}

async function fetchJsonWithTimeout(fetchFn, url, timeoutMs) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => { try { ctl && ctl.abort(); } catch (e) {} }, timeoutMs);
  try {
    const res = await Promise.race([
      fetchFn(url, { method: 'GET', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl ? ctl.signal : undefined, headers: { Accept: 'application/json' } }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs + 50))
    ]);
    if (!res || !res.ok) throw new Error('http ' + (res && res.status));
    return await res.json();
  } finally { clearTimeout(timer); }
}

// Never throws. Tries each service in turn; "Unknown" when none answers.
export async function lookupApproxLocation({ fetchFn = globalThis.fetch && globalThis.fetch.bind(globalThis), timeoutMs = GEO_TIMEOUT_MS, services = GEO_SERVICES } = {}) {
  if (typeof fetchFn !== 'function') return sanitizeGeo(null);
  for (const svc of services) {
    try {
      const json = await fetchJsonWithTimeout(fetchFn, svc.url, timeoutMs);
      const parsed = svc.parse(json);
      const geo = sanitizeGeo(parsed);
      if (geo.city !== UNKNOWN || geo.region !== UNKNOWN || geo.country !== UNKNOWN) return geo;
    } catch (e) { /* try the next service */ }
  }
  return sanitizeGeo(null);
}

// -------------------------------------------------------------------- entry
const clip = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) : '');

export function buildAccessEntry({ uid, isAnonymous, displayName, email, linkId, ua = {}, geo = {} }) {
  const g = sanitizeGeo(geo);
  const mail = clip(String(email || '').toLowerCase(), ACCESS_LOG_MAX.email);
  return {
    uid: clip(String(uid || ''), 128),
    isAnonymous: Boolean(isAnonymous) && !mail,
    name: mail ? clip(String(displayName || ''), ACCESS_LOG_MAX.name) : '',
    email: mail,
    linkId: /^[0-9a-f]{6}$/.test(linkId || '') ? linkId : '',
    linkLive: true,
    browser: clip(ua.browser || 'Other', ACCESS_LOG_MAX.browser),
    os: clip(ua.os || 'Other', ACCESS_LOG_MAX.os),
    device: clip(ua.device || 'Desktop', ACCESS_LOG_MAX.device),
    city: g.city,
    region: g.region,
    country: g.country
  };
}

// ----------------------------------------------------------------- throttle
function readStamps(storage) {
  try {
    const raw = storage && storage.getItem(ACCESS_LOG_STORAGE_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  } catch (e) { return {}; }
}
function writeStamps(storage, stamps) {
  try { storage && storage.setItem(ACCESS_LOG_STORAGE_KEY, JSON.stringify(stamps)); } catch (e) {}
}
export function throttleKey(uid, linkId, email) { return uid + '|' + linkId + '|' + (email ? 'g' : 'a'); }
export function isThrottled(stamps, key, now, windowMs = ACCESS_LOG_THROTTLE_MS) {
  const at = Number(stamps && stamps[key]);
  return Number.isFinite(at) && now - at >= 0 && now - at < windowMs;
}

const inFlight = new Set();

// Records one visit. Best effort: never throws, never blocks the guest view
// (callers do not await it). The location lookup runs only after the throttle
// says this visit needs an entry.
export async function recordShareVisit({ store, user, token, storage, fetchFn, now = Date.now(), nav, timeoutMs, services, subtle } = {}) {
  try {
    if (!store || typeof store.logVisit !== 'function') return { status: 'skipped', reason: 'no-store' };
    if (!user || !user.uid) return { status: 'skipped', reason: 'no-user' };
    const linkId = await shareLinkId(token, subtle);
    if (!linkId) return { status: 'skipped', reason: 'no-link-id' };
    const email = String(user.email || '').toLowerCase();
    const key = throttleKey(user.uid, linkId, email);
    const stamps = readStamps(storage);
    if (inFlight.has(key) || isThrottled(stamps, key, now)) return { status: 'throttled' };
    inFlight.add(key);
    // Stamp first so a second call during the lookup cannot add a duplicate.
    const fresh = {};
    Object.keys(stamps).forEach(k => { if (isThrottled(stamps, k, now)) fresh[k] = stamps[k]; });
    fresh[key] = now;
    writeStamps(storage, fresh);
    try {
      const navigatorLike = nav || (typeof navigator !== 'undefined' ? navigator : {});
      const ua = summariseUserAgent(navigatorLike.userAgent, { maxTouchPoints: navigatorLike.maxTouchPoints || 0 });
      const geo = await lookupApproxLocation({ fetchFn, timeoutMs, services });
      const entry = buildAccessEntry({ uid: user.uid, isAnonymous: user.isAnonymous, displayName: user.displayName, email, linkId, ua, geo });
      const id = await store.logVisit(entry);
      return { status: 'logged', id, entry };
    } catch (err) {
      // permission-denied (rules not deployed yet): keep the stamp, do not retry on every reload.
      if (!(err && err.code === 'permission-denied')) {
        const again = readStamps(storage);
        delete again[key];
        writeStamps(storage, again);
      }
      return { status: 'error', code: (err && err.code) || 'error' };
    } finally { inFlight.delete(key); }
  } catch (e) { return { status: 'error', code: 'error' }; }
}

// ------------------------------------------------------------ admin viewer
export function visitTime(createdAt) {
  if (!createdAt) return null;
  if (createdAt instanceof Date) return Number.isNaN(createdAt.getTime()) ? null : createdAt;
  if (typeof createdAt.toDate === 'function') { try { return createdAt.toDate(); } catch (e) { return null; } }
  if (typeof createdAt.seconds === 'number') return new Date(createdAt.seconds * 1000 + Math.floor((createdAt.nanoseconds || 0) / 1e6));
  if (typeof createdAt === 'number' || typeof createdAt === 'string') { const d = new Date(createdAt); return Number.isNaN(d.getTime()) ? null : d; }
  return null;
}

export function visitorLabel(entry) {
  const name = entry && typeof entry.name === 'string' ? entry.name.trim() : '';
  return name || '';
}

export function visitLocation(entry) {
  const parts = ['city', 'region', 'country'].map(k => (entry && typeof entry[k] === 'string' ? entry[k].trim() : '')).filter(p => p && p !== UNKNOWN);
  return parts.length ? parts.join(', ') : UNKNOWN;
}

export function visitDevice(entry) {
  const parts = [entry && entry.browser, entry && entry.os, entry && entry.device].filter(p => typeof p === 'string' && p);
  return parts.join(' · ') || UNKNOWN;
}

export function isCurrentLink(entry, currentLinkId) {
  return Boolean(currentLinkId) && Boolean(entry) && entry.linkId === currentLinkId;
}

export function filterVisits(entries, { query = '', link = 'all', currentLinkId = '' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  return (entries || []).filter(e => {
    if (link === 'current' && !isCurrentLink(e, currentLinkId)) return false;
    if (link === 'old' && isCurrentLink(e, currentLinkId)) return false;
    if (!q) return true;
    const hay = [visitorLabel(e) || 'anonymous visitor', e.email, visitLocation(e), visitDevice(e), e.linkId].join(' ').toLowerCase();
    return q.split(/\s+/).every(w => hay.includes(w));
  });
}

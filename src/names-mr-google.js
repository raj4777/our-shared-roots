/**
 * On-click Google Input Tools suggestions for a single romanized name.
 * Never call this automatically or in bulk — only from a user click.
 * Unofficial public endpoint; no API key.
 */

export const GOOGLE_INPUTTOOLS_ORIGIN = 'https://inputtools.google.com';
export const GOOGLE_INPUTTOOLS_ITC = 'mr-t-i0-und';
const DEFAULT_NUM = 5;
const REQUEST_TIMEOUT_MS = 12000;

export function googleInputToolsUrl(text, { num = DEFAULT_NUM } = {}) {
  const latin = String(text || '').trim();
  const params = new URLSearchParams({
    text: latin,
    itc: GOOGLE_INPUTTOOLS_ITC,
    num: String(Math.max(1, Math.min(Number(num) || DEFAULT_NUM, 5))),
    cp: '0',
    cs: '1',
    ie: 'utf-8',
    oe: 'utf-8',
    app: 'demopage'
  });
  return `${GOOGLE_INPUTTOOLS_ORIGIN}/request?${params.toString()}`;
}

function isDevanagariToken(s) {
  return /[\u0900-\u097F]/.test(String(s || ''));
}

/** Parse the unofficial ["SUCCESS",[[latin,[...suggestions],...]]] payload. */
export function parseGoogleInputToolsResponse(data, { limit = DEFAULT_NUM } = {}) {
  let body = data;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { return []; }
  }
  if (!Array.isArray(body) || body[0] !== 'SUCCESS' || !Array.isArray(body[1])) return [];
  const entry = body[1][0];
  const list = entry && Array.isArray(entry[1]) ? entry[1] : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const s = String(item || '').trim();
    if (!s || seen.has(s) || !isDevanagariToken(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

export function googleMrStatusMessage(reason) {
  if (reason === 'empty') return 'Enter the English name first.';
  if (reason === 'offline') return 'You appear to be offline. Try again when you are online.';
  if (reason === 'empty-result') return 'Google returned no suggestions.';
  return 'Could not reach Google. Try again in a moment.';
}

function isOffline() {
  try {
    if (typeof navigator !== 'undefined' && navigator && navigator.onLine === false) return true;
  } catch (e) { /* ignore */ }
  return false;
}

/**
 * Fetch up to 5 Marathi suggestions for one Latin name.
 * Pass fetchImpl in tests to mock the network.
 */
export async function fetchGoogleMrSuggestions(text, { fetchImpl, signal, num = DEFAULT_NUM } = {}) {
  const latin = String(text || '').trim();
  if (!latin) return { ok: false, reason: 'empty', suggestions: [] };
  if (isOffline()) return { ok: false, reason: 'offline', suggestions: [] };

  const f = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!f) return { ok: false, reason: 'error', suggestions: [] };

  let timeoutId = 0;
  const ctrl = !signal && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const useSignal = signal || (ctrl && ctrl.signal);
  if (ctrl) timeoutId = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await f(googleInputToolsUrl(latin, { num }), { method: 'GET', signal: useSignal });
    if (!res || !res.ok) return { ok: false, reason: 'error', suggestions: [] };
    const data = typeof res.json === 'function' ? await res.json() : null;
    const suggestions = parseGoogleInputToolsResponse(data, { limit: 5 });
    if (!suggestions.length) return { ok: false, reason: 'empty-result', suggestions: [] };
    return { ok: true, suggestions };
  } catch (err) {
    return { ok: false, reason: 'error', suggestions: [] };
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

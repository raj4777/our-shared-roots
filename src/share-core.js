import { applyAutoMarathiNames, applyMrSurnameRules, collectNameSearchTexts, compactMrAuto, MR_NAME_PAIRS, transliterateToMr } from './names-mr.js';
import { ACCESS_LOG_COLLECTION, ACCESS_LOG_LIMIT } from './access-log-core.js';
// Share links, the guest (link-visitor) view, and suggested changes.
// Pure logic plus a small Firestore store; both pages pass in the Firestore
// functions they already import, so this file never loads Firebase itself.
//
// Document IDs follow the archive id from config.js (default: familytree):
//   shareConfig/{archiveId}           Super Admin only: { token, active, treeId, updatedAt, updatedByUid, focusPersonId?, centralPersonId? }
//   shareLinks/{token}                Super Admin only (get by id, never listed): { active, treeId, createdAt, createdByUid, focusPersonId?, centralPersonId? }
//                                     centralPersonId is the per-link focus (focusPersonId is kept in sync for older docs).
//   guestAccess/{uid}                 the visitor's own pointer: { token, createdAt }
//   archives/{archiveId}_guest        redacted tree for link visitors (written by editors)
//   suggestions/{id}                  suggested changes from Google-signed-in users
//   shareAccessLog/{id}               append-only log of share-link visits (see access-log-core.js): visitors create, only the Super Admin reads or deletes

export const DEFAULT_TREE_ID = 'familytree';

export function resolveTreeId(explicit) {
  if (typeof explicit === 'function') {
    try { const v = String(explicit() || '').trim(); if (v) return v; } catch (e) {}
  } else if (explicit) {
    const v = String(explicit).trim();
    if (v) return v;
  }
  try {
    if (typeof window !== 'undefined' && window.OSR_CONFIG && window.OSR_CONFIG.archiveId) {
      const v = String(window.OSR_CONFIG.archiveId).trim();
      if (v) return v;
    }
  } catch (e) {}
  return DEFAULT_TREE_ID;
}

export function shareConfigPath(treeId) { return ['shareConfig', resolveTreeId(treeId)]; }
export function guestDocPath(treeId) { return ['archives', resolveTreeId(treeId) + '_guest']; }
export const GUEST_FORMAT = 'guest-v1';
export const GUEST_TOKEN_STORAGE_KEY = 'osr_guest_token_v1';
export const SHARE_FOCUS_STORAGE_KEY = 'osr_share_focus_v1';
export const GUEST_BANNER_TEXT = 'Viewing as guest. Sign in with Google to see full details.';
export const TOKEN_BYTES = 32; // 256 bits -> 43 base64url characters

export function generateShareToken(cryptoObj = globalThis.crypto) {
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') throw new Error('crypto.getRandomValues is not available');
  const bytes = new Uint8Array(TOKEN_BYTES);
  cryptoObj.getRandomValues(bytes);
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function isWellFormedToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9_-]{40,128}$/.test(token);
}

export function readShareTokenFromUrl(href) {
  try {
    const t = new URL(href).searchParams.get('t');
    return isWellFormedToken(t) ? t : '';
  } catch (e) { return ''; }
}

export function isWellFormedPersonId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(id);
}

export function readShareFocusFromUrl(href) {
  try {
    const p = new URL(href).searchParams.get('p');
    return isWellFormedPersonId(p) ? p : '';
  } catch (e) { return ''; }
}

// The tree page lives next to admin.html. A focused link is
// "<this folder>/?t=<token>&p=<personId>". p= is the explicit URL focus.
// The same id is also stored on shareLinks/{token} as centralPersonId (and
// the older focusPersonId) and served in the guest document as
// shareFocusPersonId, so a visitor still lands on that person if a messenger
// strips the query string. Guests cannot read shareLinks/{token}.
export function buildShareUrl(pageHref, token, focusPersonId) {
  const u = new URL('./', pageHref);
  u.search = '';
  u.hash = '';
  u.searchParams.set('t', token);
  if (isWellFormedPersonId(focusPersonId)) u.searchParams.set('p', focusPersonId);
  return u.toString();
}

export function stripShareTokenFromUrl(href) {
  const u = new URL(href);
  u.searchParams.delete('t');
  return u.toString();
}

export function birthYearOfPerson(person) {
  const ev = (Array.isArray(person && person.events) ? person.events : []).find(e => e && e.type === 'BIRT');
  const m = String((ev && ev.date) || '').match(/((?:1[0-9]{3}|20[0-9]{2}))/);
  return m ? m[1] : '';
}

export function personDisplayName(person) {
  if (!person) return '';
  const parts = [person.prefix, person.given, person.surname, person.suffix].map(v => String(v || '').trim()).filter(Boolean);
  return parts.join(' ') || 'Unnamed';
}

// "Name (birth year)" so two people with the same name can be told apart.
export function personShareLabel(person) {
  const name = personDisplayName(person) || 'Unnamed';
  const mrParts = [person && person.givenMr, person && person.surnameMr].map(v => String(v || '').trim()).filter(Boolean);
  const mr = mrParts.join(' ');
  const withScript = (mr && mr !== name) ? `${name} · ${mr}` : name;
  const year = birthYearOfPerson(person);
  return year ? `${withScript} (${year})` : withScript;
}

// Prefer the newer centralPersonId, then the older focusPersonId, so existing
// shareLinks / shareConfig documents keep working.
export function readShareFocusIdFromConfig(cfg) {
  if (!cfg) return '';
  const id = cfg.centralPersonId || cfg.focusPersonId || '';
  return isWellFormedPersonId(id) ? id : '';
}

export function shareLinkFocusFields(focusPersonId) {
  const focus = isWellFormedPersonId(focusPersonId) ? focusPersonId : '';
  return { focusPersonId: focus, centralPersonId: focus };
}

export function shareFocusIdFromGuestDoc(data) {
  if (!data) return '';
  try {
    const view = (typeof data.payloadJson === 'string') ? JSON.parse(data.payloadJson) : data;
    const id = (view && (view.shareFocusPersonId || view.shareFocusPersonId === '')) ? view.shareFocusPersonId : '';
    return isWellFormedPersonId(id) ? id : '';
  } catch (e) { return ''; }
}

export function filterPeopleForShare(persons, query) {
  const list = Object.values(persons || {}).filter(p => p && p.id);
  const q = String(query || '').trim().toLowerCase();
  const rows = list.map(p => ({ id: p.id, label: personShareLabel(p), person: p }));
  rows.sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  if (!q) return rows;
  // Latin typing also matches Marathi names by transliteration ("ravi" finds रवि),
  // including people whose name was only entered in Devanagari.
  let qMr = '';
  if (/[a-z]/.test(q) && !/[\u0900-\u097F]/.test(q)) {
    try { qMr = transliterateToMr(q); } catch (e) { qMr = ''; }
    if (qMr === q) qMr = '';
  }
  return rows.filter(r => {
    if (r.label.toLowerCase().includes(q) || r.id.toLowerCase().includes(q)) return true;
    const texts = collectNameSearchTexts(r.person).map(text => String(text).toLowerCase());
    if (texts.some(text => text.includes(q))) return true;
    return !!qMr && texts.some(text => text.includes(qMr));
  });
}

// First id that still exists in the tree wins. Typical order: explicit URL
// param, then the per-link id served in the guest doc, then the tree's default
// root. A deleted or unknown id is skipped.
export function resolveViewPersonId(persons, ...ids) {
  for (const id of ids) {
    if (id && persons && persons[id]) return id;
  }
  const keys = Object.keys(persons || {});
  return keys[0] || '';
}

export function resolveShareFocusPersonId(persons, requestedId, fallbackId) {
  return resolveViewPersonId(persons, requestedId, fallbackId);
}

// ---------------------------------------------------------------- redaction
// Allow-list: anything not named here is dropped, so a new private field added
// later stays out of the guest view by default.
const NAME_FIELDS = ['id', 'given', 'surname', 'nickname', 'altName', 'prefix', 'suffix', 'sex', 'livingStatus', 'givenMr', 'surnameMr', 'altNameMr', 'nicknameMr'];
const DECEASED_EVENT_TYPES = new Set(['BIRT', 'DEAT', 'BURI', 'CREM', 'BAPM', 'CHR', 'MARR', 'RESI', 'OCCU', 'EDUC', 'IMMI', 'EMIG']);

export function isDeceasedForGuest(person) {
  // Only an explicit "deceased" shows dates and places; unknown counts as living.
  return Boolean(person && person.livingStatus === 'deceased');
}

function str(v, max = 500) { return typeof v === 'string' ? v.slice(0, max) : ''; }

export function redactPersonForGuest(p) {
  const out = {};
  NAME_FIELDS.forEach(k => { if (p[k] != null && p[k] !== '') out[k] = typeof p[k] === 'string' ? str(p[k], 200) : p[k]; });
  if (p.mrAuto && typeof p.mrAuto === 'object') {
    const auto = {};
    MR_NAME_PAIRS.forEach(({ mr }) => { if (p.mrAuto[mr]) auto[mr] = true; });
    if (Object.keys(auto).length) out.mrAuto = auto;
  }
  out.id = p.id;
  out.emails = [];
  out.media = [];
  out.assertions = [];
  out.customTags = [];
  out.events = [];
  if (!out.livingStatus) out.livingStatus = 'living';
  if (isDeceasedForGuest(p)) {
    out.events = (Array.isArray(p.events) ? p.events : [])
      .filter(e => e && DECEASED_EVENT_TYPES.has(e.type))
      .map(e => ({ id: str(e.id, 100), type: e.type, date: str(e.date, 100), place: str(e.place, 300) }));
    if (typeof p.village === 'string' && p.village) out.village = str(p.village, 300);
    // A Firebase download URL is already public to anyone who has it.
    if (typeof p.photoUrl === 'string' && /^https:\/\//.test(p.photoUrl)) out.photoUrl = p.photoUrl;
  }
  return out;
}

export function redactStateForGuest(state, opts = {}) {
  const persons = {};
  const srcPersons = (state && state.persons) || {};
  Object.values(srcPersons).forEach(p => { if (p && p.id) persons[p.id] = redactPersonForGuest(p); });
  const families = {};
  Object.values((state && state.families) || {}).forEach(f => {
    if (!f || !f.id) return;
    const a = srcPersons[f.partner1Id], b = srcPersons[f.partner2Id];
    const bothDeceased = (!f.partner1Id || isDeceasedForGuest(a)) && (!f.partner2Id || isDeceasedForGuest(b));
    const out = {
      id: f.id,
      partner1Id: f.partner1Id || null,
      partner2Id: f.partner2Id || null,
      status: str(f.status, 40),
      marriageDate: '', marriagePlace: '',
      children: (Array.isArray(f.children) ? f.children : [])
        .filter(c => c && c.personId)
        .map(c => ({ personId: c.personId, linkage: str(c.linkage, 40) || 'biological' }))
    };
    if (bothDeceased) {
      out.marriageDate = str(f.marriageDate, 100);
      out.marriagePlace = str(f.marriagePlace, 300);
      if (f.divorceDate) out.divorceDate = str(f.divorceDate, 100);
      if (f.divorcePlace) out.divorcePlace = str(f.divorcePlace, 300);
    }
    families[f.id] = out;
  });
  const title = str(state && state.tree && state.tree.title, 500) || 'Family Tree';
  const storedRaw = (opts && opts.shareFocusPersonId) || '';
  const shareFocusPersonId = (isWellFormedPersonId(storedRaw) && persons[storedRaw]) ? storedRaw : null;
  return {
    format: GUEST_FORMAT,
    tree: { id: str(state && state.tree && state.tree.id, 100) || 'tree', title, revision: (state && state.tree && state.tree.revision) || 1 },
    persons,
    families,
    // Tree default root (fallback when the link has no focus, or the focused
    // person was deleted). Only an id already present in `persons`.
    centralPersonId: (state && state.centralPersonId && persons[state.centralPersonId]) ? state.centralPersonId : null,
    // Per-link focus copied from shareLinks/{token}.centralPersonId so a guest
    // whose URL params were stripped still lands on that person.
    shareFocusPersonId
  };
}

export function buildGuestDocFields(state, meta, opts = {}) {
  const view = redactStateForGuest(state, opts);
  return {
    format: GUEST_FORMAT,
    payloadJson: JSON.stringify(view),
    revision: view.tree.revision,
    updatedAt: meta.updatedAt,
    updatedByEmail: meta.updatedByEmail,
    updatedByUid: meta.updatedByUid
  };
}

// Turns the guest document into a state the tree page can render.
export function guestStateFromDoc(data) {
  if (!data || data.format !== GUEST_FORMAT || typeof data.payloadJson !== 'string') return null;
  const view = JSON.parse(data.payloadJson);
  return {
    tree: view.tree || { title: 'Family Tree', revision: 1 },
    persons: view.persons || {},
    families: view.families || {},
    centralPersonId: view.centralPersonId || null,
    shareFocusPersonId: view.shareFocusPersonId || null,
    superAdminEmail: '',
    accessControl: { permissions: [], auditLog: [] },
    changeEvents: [],
    changeSequence: 0
  };
}

// Editors refresh the guest copy after a tree save, but they cannot read
// shareConfig / shareLinks. If the caller does not pass a share focus, keep
// the one already published so a later save does not drop the per-link person.
export async function publishGuestViewWithFocus(store, state, meta, opts = {}) {
  let focus = opts.shareFocusPersonId;
  if (focus === undefined) {
    try { focus = shareFocusIdFromGuestDoc(await store.loadGuestView()); }
    catch (e) { focus = ''; }
  }
  const fields = buildGuestDocFields(state, meta, { shareFocusPersonId: focus });
  await store.publishGuestView(fields);
  return fields;
}

// --------------------------------------------------------------- suggestions
export const SUGGESTION_FIELDS = [
  { key: 'given', label: 'First name' },
  { key: 'surname', label: 'Surname' },
  { key: 'nickname', label: 'Nickname' },
  { key: 'altName', label: 'Maiden / birth surname' },
  { key: 'birthDate', label: 'Birth date' },
  { key: 'birthPlace', label: 'Birth place' },
  { key: 'deathDate', label: 'Death date' },
  { key: 'deathPlace', label: 'Death place' },
  { key: 'other', label: 'Something else (describe it)' }
];
export const SUGGESTION_FIELD_KEYS = SUGGESTION_FIELDS.map(f => f.key);
export const SUGGESTION_MAX = 2000;
export const SUGGESTION_ACTIONS = ['update', 'create', 'delete', 'note'];
export const SUGGESTION_RELATIONS = ['parent', 'child', 'spouse', 'sibling'];
export const PROPOSED_PERSON_KEYS = ['prefix', 'given', 'surname', 'suffix', 'nickname', 'sex', 'livingStatus', 'birthDate', 'birthPlace', 'deathDate', 'deathPlace'];

export function suggestionFieldLabel(key) {
  const f = SUGGESTION_FIELDS.find(x => x.key === key);
  return f ? f.label : key;
}

export function suggestionAction(s) {
  if (s && SUGGESTION_ACTIONS.includes(s.action)) return s.action;
  if (s && s.field === 'other') return 'note';
  return 'update';
}

export function suggestionRelationLabel(relation) {
  return ({ parent: 'Parent', child: 'Child', spouse: 'Spouse', sibling: 'Sibling' })[relation] || relation || '';
}

export function suggestionActionLabel(s) {
  const act = suggestionAction(s);
  if (act === 'create') return 'New ' + (suggestionRelationLabel(s.relation) || 'relative').toLowerCase();
  if (act === 'delete') return 'Remove person';
  if (act === 'note') return 'Note';
  return suggestionFieldLabel(s && s.field);
}

function eventFor(person, type) {
  return (Array.isArray(person && person.events) ? person.events : []).find(e => e && e.type === type) || null;
}

export function currentValueForField(person, field) {
  if (!person) return '';
  switch (field) {
    case 'given': case 'surname': case 'nickname': case 'altName':
      return str(person[field], SUGGESTION_MAX);
    case 'birthDate': return str(eventFor(person, 'BIRT')?.date, SUGGESTION_MAX);
    case 'birthPlace': return str(eventFor(person, 'BIRT')?.place, SUGGESTION_MAX);
    case 'deathDate': return str(eventFor(person, 'DEAT')?.date, SUGGESTION_MAX);
    case 'deathPlace': return str(eventFor(person, 'DEAT')?.place, SUGGESTION_MAX);
    default: return '';
  }
}

export function sanitizeProposedPerson(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  PROPOSED_PERSON_KEYS.forEach(k => { out[k] = str(typeof src[k] === 'string' ? src[k].trim() : src[k], k === 'prefix' || k === 'suffix' || k === 'sex' || k === 'livingStatus' ? 40 : SUGGESTION_MAX); });
  out.sex = (out.sex === 'M' || out.sex === 'F') ? out.sex : 'U';
  out.livingStatus = out.livingStatus === 'deceased' ? 'deceased' : 'living';
  return out;
}

// Same approved surname rules as the editor, used only to fill empty fields.
export function applySpouseNameDefaults(anchor, person) {
  const husbandToWife = Boolean(anchor && anchor.sex === 'M' && person && person.sex === 'F');
  const anchorSurname = String((anchor && anchor.surname) || '').trim();
  const currentSurname = String((person && person.surname) || '').trim();
  const currentMaiden = String((person && person.altName) || '').trim();
  const out = { surname: currentSurname, altName: currentMaiden };
  if (husbandToWife) {
    if (!currentSurname) {
      out.surname = anchorSurname;
    } else if (anchorSurname && currentSurname !== anchorSurname) {
      if (!currentMaiden) out.altName = currentSurname;
      out.surname = anchorSurname;
    }
  } else if (!currentSurname) {
    out.surname = anchorSurname;
  }
  return out;
}

export function defaultSurnameForNewChild(anchor, state, currentSurname) {
  const existing = String(currentSurname || '').trim();
  if (existing) return existing;
  const anchorId = anchor && anchor.id;
  const families = (state && state.families) || {};
  const persons = (state && state.persons) || {};
  const fam = Object.values(families).find((f) => f && (f.partner1Id === anchorId || f.partner2Id === anchorId));
  const p1 = fam && fam.partner1Id ? persons[fam.partner1Id] : null;
  const p2 = fam && fam.partner2Id ? persons[fam.partner2Id] : null;
  const father = (p1 && p1.sex === 'M') ? p1 : (p2 && p2.sex === 'M') ? p2 : null;
  if (father) {
    const fromFather = String(father.surname || '').trim();
    if (fromFather) return fromFather;
  }
  return String((anchor && anchor.surname) || '').trim();
}

// Prefill only: a surname the contributor already typed is kept.
export function applyNamePrefill(anchor, relation, proposed, state) {
  const p = sanitizeProposedPerson(proposed);
  const typedSurname = String((proposed && proposed.surname) || '').trim();
  if (typedSurname) return p;
  if (relation === 'spouse') {
    const defs = applySpouseNameDefaults(anchor, p);
    p.surname = defs.surname;
    if (!p.altName) p.altName = defs.altName;
  } else if (relation === 'child') {
    p.surname = defaultSurnameForNewChild(anchor, state, '');
  } else if (relation === 'parent' || relation === 'sibling') {
    p.surname = String((anchor && anchor.surname) || '').trim();
  }
  return p;
}

function personFromProposed(id, proposed, idFactory) {
  const p = sanitizeProposedPerson(proposed);
  const ev = [];
  if (p.birthDate || p.birthPlace) ev.push({ id: idFactory ? idFactory('evt') : ('evt_' + id + '_b'), type: 'BIRT', date: p.birthDate, place: p.birthPlace });
  if (p.deathDate || p.deathPlace) ev.push({ id: idFactory ? idFactory('evt') : ('evt_' + id + '_d'), type: 'DEAT', date: p.deathDate, place: p.deathPlace });
  const person = {
    id,
    prefix: p.prefix, given: p.given, surname: p.surname, suffix: p.suffix, nickname: p.nickname,
    sex: p.sex, livingStatus: p.livingStatus,
    emails: [], photoUrl: '', media: [], bio: '', events: ev, assertions: [], customTags: []
  };
  applyAutoMarathiNames(person);
  compactMrAuto(person);
  return person;
}

export function applyCreateRelativeToState(state, s, { idFactory } = {}) {
  const anchor = state && state.persons && state.persons[s.personId];
  if (!anchor) return { ok: false, applied: false, error: 'That person is no longer in the tree.' };
  const relation = SUGGESTION_RELATIONS.includes(s.relation) ? s.relation : '';
  if (!relation) return { ok: false, applied: false, error: 'Choose how this person is related.' };
  const names = applyNamePrefill(anchor, relation, s.proposedPerson || {}, state);
  if (!names.given && !names.surname) return { ok: false, applied: false, error: 'Give the new person a first or last name.' };
  const makeId = idFactory || ((prefix) => prefix + '_' + Date.now().toString(36));
  const newId = makeId('p');
  state.persons[newId] = personFromProposed(newId, names, makeId);
  const created = state.persons[newId];
  let sourceForSurname = null;
  if (relation === 'spouse') {
    sourceForSurname = anchor;
  } else if (relation === 'child') {
    const families = state.families || {};
    const persons = state.persons || {};
    const fam = Object.values(families).find((f) => f && (f.partner1Id === anchor.id || f.partner2Id === anchor.id));
    const p1 = fam && fam.partner1Id ? persons[fam.partner1Id] : null;
    const p2 = fam && fam.partner2Id ? persons[fam.partner2Id] : null;
    sourceForSurname = (p1 && p1.sex === 'M') ? p1 : (p2 && p2.sex === 'M') ? p2 : anchor;
  } else if (relation === 'parent' || relation === 'sibling') {
    sourceForSurname = anchor;
  }
  if (sourceForSurname) {
    applyMrSurnameRules(created, { surname: created.surname, altName: created.altName }, { sourcePerson: sourceForSurname });
  }
  compactMrAuto(created);
  if (relation === 'parent') {
    let parentFam = Object.values(state.families).find(f => (f.children || []).some(c => c.personId === s.personId));
    if (parentFam && (!parentFam.partner1Id || !parentFam.partner2Id)) {
      if (!parentFam.partner1Id) parentFam.partner1Id = newId;
      else parentFam.partner2Id = newId;
    } else {
      const famId = makeId('f');
      state.families[famId] = { id: famId, partner1Id: newId, partner2Id: null, marriageDate: '', marriagePlace: '', status: 'married', children: [{ personId: s.personId, linkage: 'biological' }] };
    }
  } else if (relation === 'spouse') {
    const openFam = Object.values(state.families).find(f =>
      (f.partner1Id === s.personId && !f.partner2Id) || (f.partner2Id === s.personId && !f.partner1Id)
    );
    if (openFam) {
      if (!openFam.partner1Id) openFam.partner1Id = newId;
      else openFam.partner2Id = newId;
    } else {
      const famId = makeId('f');
      state.families[famId] = { id: famId, partner1Id: s.personId, partner2Id: newId, marriageDate: '', marriagePlace: '', status: 'married', children: [] };
    }
  } else if (relation === 'child') {
    let fam = Object.values(state.families).find(f => f.partner1Id === s.personId || f.partner2Id === s.personId);
    if (!fam) {
      const famId = makeId('f');
      fam = { id: famId, partner1Id: s.personId, partner2Id: null, marriageDate: '', marriagePlace: '', status: 'married', children: [] };
      state.families[famId] = fam;
    }
    fam.children = fam.children || [];
    fam.children.push({ personId: newId, linkage: 'biological' });
  } else if (relation === 'sibling') {
    let parentFam = Object.values(state.families).find(f => (f.children || []).some(c => c.personId === s.personId));
    if (!parentFam) {
      const parentId = makeId('p');
      const psurname = String(anchor.surname || names.surname || '').trim();
      state.persons[parentId] = { id: parentId, given: 'Parent', surname: psurname, altName: '', sex: 'U', livingStatus: 'deceased', emails: [], photoUrl: '', media: [], bio: '', events: [], assertions: [], customTags: [] };
      const famId = makeId('f');
      parentFam = { id: famId, partner1Id: parentId, partner2Id: null, marriageDate: '', marriagePlace: '', status: 'married', children: [{ personId: s.personId, linkage: 'biological' }] };
      state.families[famId] = parentFam;
    }
    parentFam.children = parentFam.children || [];
    parentFam.children.push({ personId: newId, linkage: 'biological' });
  }
  const who = personDisplayName(state.persons[newId]) || 'a relative';
  const of = personDisplayName(anchor) || 'the selected person';
  return { ok: true, applied: true, personId: newId, summary: `Added ${suggestionRelationLabel(relation).toLowerCase()} ${who} of ${of}` };
}

export function describeDeleteImpact(state, personId) {
  const person = state && state.persons && state.persons[personId];
  if (!person) return { refuse: true, reason: 'That person is no longer in the tree.', partners: [], children: [], parents: [], isCentral: false, isLast: false, summary: 'That person is no longer in the tree.' };
  const ids = Object.keys(state.persons || {});
  const isLast = ids.length <= 1;
  const partners = [];
  const children = [];
  const parents = [];
  Object.values(state.families || {}).forEach(f => {
    if (!f) return;
    const isPartner = f.partner1Id === personId || f.partner2Id === personId;
    if (isPartner) {
      const otherId = f.partner1Id === personId ? f.partner2Id : f.partner1Id;
      if (otherId && state.persons[otherId]) partners.push(otherId);
      (f.children || []).forEach(c => { if (c && c.personId && state.persons[c.personId]) children.push(c.personId); });
    }
    if ((f.children || []).some(c => c && c.personId === personId)) {
      [f.partner1Id, f.partner2Id].forEach(id => { if (id && state.persons[id]) parents.push(id); });
    }
  });
  const uniq = arr => [...new Set(arr)];
  const P = uniq(partners), C = uniq(children), R = uniq(parents);
  const nameOf = id => personDisplayName(state.persons[id]) || id;
  const bits = [];
  if (P.length) bits.push('partner' + (P.length > 1 ? 's ' : ' ') + P.map(nameOf).join(', '));
  if (C.length) bits.push('child' + (C.length > 1 ? 'ren ' : ' ') + C.map(nameOf).join(', '));
  if (R.length) bits.push('parent' + (R.length > 1 ? 's ' : ' ') + R.map(nameOf).join(', '));
  let summary, refuse = false, reason = '';
  if (isLast) {
    refuse = true;
    reason = 'This is the only person in the tree, so they cannot be removed.';
    summary = reason;
  } else if (bits.length) {
    summary = 'Removing them will detach their links to ' + bits.join('; ') + '. Those relatives stay in the tree.';
  } else {
    summary = 'They have no remaining family links in the tree.';
  }
  return { refuse, reason, partners: P, children: C, parents: R, isCentral: state.centralPersonId === personId, isLast, summary };
}

export function applyPersonDeletion(state, personId) {
  const impact = describeDeleteImpact(state, personId);
  if (impact.refuse) return { ok: false, applied: false, error: impact.reason, impact };
  const person = state.persons[personId];
  const name = personDisplayName(person) || 'a person';
  delete state.persons[personId];
  Object.keys(state.families || {}).forEach(fid => {
    const f = state.families[fid];
    if (!f) return;
    if (f.partner1Id === personId) f.partner1Id = null;
    if (f.partner2Id === personId) f.partner2Id = null;
    f.children = (f.children || []).filter(c => c.personId !== personId);
    if (!f.partner1Id && !f.partner2Id && f.children.length === 0) delete state.families[fid];
  });
  if (state.selectedPersonId === personId) state.selectedPersonId = Object.keys(state.persons)[0] || null;
  if (state.centralPersonId === personId) state.centralPersonId = state.selectedPersonId;
  return { ok: true, applied: true, summary: 'Removed ' + name, impact };
}

function autoNewValue(action, field, newValue, relation, proposed, note) {
  const typed = str(String(newValue == null ? '' : newValue).trim(), SUGGESTION_MAX);
  if (typed) return typed;
  if (action === 'create') {
    const p = sanitizeProposedPerson(proposed);
    const name = [p.given, p.surname].filter(Boolean).join(' ').trim();
    return str((suggestionRelationLabel(relation) + (name ? ' ' + name : '')).trim() || 'New relative', SUGGESTION_MAX);
  }
  if (action === 'delete') return 'Remove from the tree';
  if (action === 'note') return str(String(note || '').trim(), SUGGESTION_MAX);
  return '';
}

// Exactly the fields the rules accept on create (createdAt is added by the store).
export function buildSuggestion({ personId, action, field, oldValue, newValue, note, email, uid, relation, proposedPerson }) {
  const act = SUGGESTION_ACTIONS.includes(action) ? action : (field === 'other' ? 'note' : 'update');
  const rel = (act === 'create' && SUGGESTION_RELATIONS.includes(relation)) ? relation : '';
  const proposed = act === 'create' ? sanitizeProposedPerson(proposedPerson) : {};
  const s = {
    personId: str(personId, 100),
    action: act,
    field: (act === 'update' && SUGGESTION_FIELD_KEYS.includes(field) && field !== 'other') ? field : (act === 'note' ? 'other' : 'other'),
    oldValue: str(oldValue, SUGGESTION_MAX),
    newValue: autoNewValue(act, field, newValue, rel, proposed, note),
    note: str(String(note == null ? '' : note).trim(), SUGGESTION_MAX),
    email: String(email || '').trim().toLowerCase(),
    uid: String(uid || ''),
    status: 'pending',
    relation: rel,
    proposedPerson: proposed
  };
  return s;
}

export function validateSuggestion(s) {
  if (!s.personId) return 'Choose a person first.';
  if (!s.email || !s.uid) return 'Sign in with Google to suggest a change.';
  const act = suggestionAction(s);
  if (act === 'delete') return s.note ? '' : 'Please give a reason for removing this person.';
  if (act === 'create') {
    if (!SUGGESTION_RELATIONS.includes(s.relation)) return 'Choose how this person is related.';
    const p = s.proposedPerson || {};
    if (!String(p.given || '').trim() && !String(p.surname || '').trim()) return 'Enter a first or last name.';
    return '';
  }
  if (act === 'note') return (s.newValue || s.note) ? '' : 'Describe the change.';
  if (!s.newValue) return 'Enter the new value.';
  return '';
}

function ensureEvent(person, type, idFactory) {
  if (!Array.isArray(person.events)) person.events = [];
  let ev = eventFor(person, type);
  if (!ev) {
    ev = { id: idFactory ? idFactory('evt') : ('evt_' + Date.now().toString(36)), type, date: '', place: '' };
    person.events.push(ev);
  }
  return ev;
}

// Applies an approved suggestion to the tree state in place.
// Returns { ok, applied, summary } ; "note" is approved without a tree edit.
export function applySuggestionToState(state, s, { idFactory } = {}) {
  const act = suggestionAction(s);
  if (act === 'create') return applyCreateRelativeToState(state, s, { idFactory });
  if (act === 'delete') return applyPersonDeletion(state, s.personId);
  const person = state && state.persons && state.persons[s.personId];
  if (!person) return { ok: false, applied: false, error: 'That person is no longer in the tree.' };
  if (act === 'note' || s.field === 'other') {
    return { ok: true, applied: false, summary: 'Marked done: ' + (s.newValue || s.note || suggestionFieldLabel('other')) };
  }
  const label = suggestionFieldLabel(s.field);
  const v = s.newValue;
  switch (s.field) {
    case 'given': case 'surname': case 'nickname': case 'altName':
      person[s.field] = v;
      applyAutoMarathiNames(person);
      compactMrAuto(person);
      break;
    case 'birthDate': ensureEvent(person, 'BIRT', idFactory).date = v; break;
    case 'birthPlace': ensureEvent(person, 'BIRT', idFactory).place = v; break;
    case 'deathDate': ensureEvent(person, 'DEAT', idFactory).date = v; break;
    case 'deathPlace': ensureEvent(person, 'DEAT', idFactory).place = v; break;
    default:
      return { ok: true, applied: false, summary: 'Marked done: ' + label };
  }
  return { ok: true, applied: true, summary: label + ' → ' + v };
}

// ----------------------------------------------------------- Firestore store
// fs: { doc, getDoc, setDoc, deleteDoc, updateDoc, writeBatch, collection, addDoc,
//       getDocs, query, orderBy, limit, serverTimestamp }
export function createShareStore(getDb, fs, opts = {}) {
  const treeId = () => resolveTreeId(opts.treeId);
  const d = (...path) => fs.doc(getDb(), ...path);
  return {
    async loadConfig() {
      const snap = await fs.getDoc(d(...shareConfigPath(treeId())));
      return snap.exists() ? snap.data() : null;
    },
    // Creates a new link. If oldToken is given, that link is deleted in the
    // same batch, so the old URL stops working at once.
    async rotate({ newToken, oldToken, active, uid, focusPersonId, centralPersonId }) {
      const id = treeId();
      const focus = shareLinkFocusFields(centralPersonId || focusPersonId);
      const b = fs.writeBatch(getDb());
      const link = { active: Boolean(active), treeId: id, createdAt: fs.serverTimestamp(), createdByUid: uid, ...focus };
      b.set(d('shareLinks', newToken), link);
      if (oldToken && oldToken !== newToken) b.delete(d('shareLinks', oldToken));
      const cfg = { token: newToken, active: Boolean(active), treeId: id, updatedAt: fs.serverTimestamp(), updatedByUid: uid, ...focus };
      b.set(d(...shareConfigPath(id)), cfg);
      await b.commit();
    },
    async setActive({ token, active, uid, focusPersonId, centralPersonId }) {
      const id = treeId();
      const focus = shareLinkFocusFields(centralPersonId || focusPersonId);
      const b = fs.writeBatch(getDb());
      b.update(d('shareLinks', token), { active: Boolean(active), ...focus });
      const cfg = { token, active: Boolean(active), treeId: id, updatedAt: fs.serverTimestamp(), updatedByUid: uid, ...focus };
      b.set(d(...shareConfigPath(id)), cfg);
      await b.commit();
    },
    async setFocusPerson({ token, active, uid, focusPersonId, centralPersonId }) {
      const id = treeId();
      const focus = shareLinkFocusFields(centralPersonId || focusPersonId);
      const b = fs.writeBatch(getDb());
      if (token) {
        b.update(d('shareLinks', token), { active: Boolean(active), ...focus });
      }
      const cfg = { token: token || '', active: Boolean(active), treeId: id, updatedAt: fs.serverTimestamp(), updatedByUid: uid, ...focus };
      b.set(d(...shareConfigPath(id)), cfg);
      await b.commit();
    },
    async publishGuestView(fields) {
      await fs.setDoc(d(...guestDocPath(treeId())), fields);
    },
    async guestViewExists() {
      const snap = await fs.getDoc(d(...guestDocPath(treeId())));
      return snap.exists();
    },
    // Visitor side: record which link this (anonymous or Google) user holds.
    async claimToken(uid, token) {
      await fs.setDoc(d('guestAccess', uid), { token, createdAt: fs.serverTimestamp() });
    },
    async loadGuestView() {
      const snap = await fs.getDoc(d(...guestDocPath(treeId())));
      return snap.exists() ? snap.data() : null;
    },
    async submitSuggestion(s) {
      const ref = await fs.addDoc(fs.collection(getDb(), 'suggestions'), { ...s, createdAt: fs.serverTimestamp() });
      return ref.id;
    },
    async listSuggestions(max = 200) {
      const q = fs.query(fs.collection(getDb(), 'suggestions'), fs.orderBy('createdAt', 'desc'), fs.limit(max));
      const snap = await fs.getDocs(q);
      return snap.docs.map(x => ({ id: x.id, ...x.data() }));
    },
    // Share-link access log. Visitors only ever create; reading and clearing is Super Admin only.
    async logVisit(entry) {
      const ref = await fs.addDoc(fs.collection(getDb(), ACCESS_LOG_COLLECTION), { ...entry, createdAt: fs.serverTimestamp() });
      return ref.id;
    },
    async listVisits(max = ACCESS_LOG_LIMIT) {
      const q = fs.query(fs.collection(getDb(), ACCESS_LOG_COLLECTION), fs.orderBy('createdAt', 'desc'), fs.limit(max));
      const snap = await fs.getDocs(q);
      return snap.docs.map(x => ({ id: x.id, ...x.data() }));
    },
    // Deletes every entry, 400 at a time. Returns how many were removed.
    async clearVisits() {
      let removed = 0;
      for (let round = 0; round < 100; round += 1) {
        const snap = await fs.getDocs(fs.query(fs.collection(getDb(), ACCESS_LOG_COLLECTION), fs.limit(400)));
        if (!snap.docs.length) break;
        const b = fs.writeBatch(getDb());
        snap.docs.forEach(x => b.delete(x.ref));
        await b.commit();
        removed += snap.docs.length;
      }
      return removed;
    },
    async reviewSuggestion(id, { status, email, uid, reviewNote = '' }) {
      await fs.updateDoc(d('suggestions', id), { status, reviewedByEmail: email, reviewedByUid: uid, reviewedAt: fs.serverTimestamp(), reviewNote: str(reviewNote, SUGGESTION_MAX) });
    }
  };
}

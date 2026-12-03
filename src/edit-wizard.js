/* Add-person wizard and click-to-edit sections (pure helpers).
 *
 * Nothing here touches the DOM or the tree state directly. tree.js renders the
 * HTML and commits through commitMutation; this module only decides:
 *  - which wizard step is shown, done, or skipped, and when Save is allowed;
 *  - the one-line plain-text summaries for done steps and closed sections;
 *  - the bilingual (en / mr) labels for both.
 * Kept separate so it can be unit-tested in Node and merged on its own. */

export const WIZARD_STEPS = ['sex', 'name', 'living', 'dates', 'more'];
export const EDIT_SECTIONS = ['identity', 'birth', 'status', 'portrait', 'contact', 'family'];
export const DEFAULT_EDIT_SECTIONS_OPEN = Object.freeze({ identity: true });

const STRINGS = {
  en: {
    wzTitle_parent: 'Add a parent',
    wzTitle_spouse: 'Add a spouse',
    wzTitle_child: 'Add a child',
    wzTitle_sibling: 'Add a sibling',
    wzFor: 'for {name}',
    wzStep_sex: 'Sex',
    wzStep_name: 'Name',
    wzStep_living: 'Living status',
    wzStep_dates: 'Birth',
    wzStep_more: 'More details (optional)',
    wzSexQ: 'Is this person male, female or unknown?',
    wzLivingQ: 'Is this person living?',
    wzDatesQ: 'When and where were they born?',
    wzMoreQ: 'Add a photo link or a short biography if you have one.',
    wzSuggested: 'Suggested from the relationship',
    male: 'Male',
    female: 'Female',
    unknownSex: 'Unknown',
    living: 'Living',
    deceased: 'Deceased',
    unknownStatus: 'Unknown',
    next: 'Next',
    skip: 'Skip',
    skipped: 'Skipped',
    save: 'Save',
    cancel: 'Cancel',
    change: 'Change',
    given: 'First (and middle) name',
    surname: 'Last name',
    marathiNames: 'Marathi names',
    mrSpelling: 'Marathi',
    editMrSpelling: 'Edit Marathi spelling',
    hideMrSpelling: 'Hide Marathi spelling',
    mrPending: 'appears as you type',
    editSurname: 'Change surname',
    noSurname: 'No surname yet',
    maiden: 'Maiden / birth surname',
    titlesSection: 'Nickname, title & suffix',
    prefix: 'Title (e.g. Dr.)',
    suffix: 'Suffix (e.g. Jr.)',
    nickname: 'Nickname',
    suggest: 'Suggest',
    suggestAgain: 'Suggest again',
    suggestMenu: 'Spelling suggestions for {field}',
    givenMr: 'Marathi first name',
    surnameMr: 'Marathi surname',
    birthDate: 'Birth date',
    birthPlace: 'Birth place',
    photoUrl: 'Portrait photo link',
    bio: 'Biography',
    deathDate: 'Death date',
    deathPlace: 'Death place',
    deathCause: 'Cause of death',
    saveNeedsName: 'Type a first name to save.',
    saveReady: 'You can save now or add more details.',
    born: 'Born {date}',
    bornIn: 'Born in {place}',
    died: 'Died {date}',
    diedIn: 'Died in {place}',
    photoAdded: 'Photo added',
    added: 'Added {name}',
    sec_identity: 'Identity',
    sec_marathi: 'Marathi names',
    sec_birth: 'Birth',
    sec_status: 'Status & death',
    sec_portrait: 'Portrait & bio',
    sec_contact: 'Contact',
    sec_family: 'Family links',
    empty_identity: 'Add a name',
    empty_marathi: 'Add Marathi names',
    empty_birth: 'Add birth details',
    empty_status: 'Add living status',
    empty_portrait: 'Add a portrait or biography',
    empty_contact: 'Add an email address',
    empty_family: 'No family links yet',
    editSection: 'Edit {section}',
    closeSection: 'Close {section}',
    editing: 'Editing: {sections}',
    tapToEdit: 'Edit',
    parents: 'Parents {n}',
    spouses: 'Spouses {n}',
    children: 'Children {n}',
    wizardRegion: 'Add a relative, step by step',
    stepDone: '{step}: {summary}. Tap to change.'
  },
  mr: {
    wzTitle_parent: 'पालक जोडा',
    wzTitle_spouse: 'जोडीदार जोडा',
    wzTitle_child: 'अपत्य जोडा',
    wzTitle_sibling: 'भावंड जोडा',
    wzFor: '{name} यांच्यासाठी',
    wzStep_sex: 'लिंग',
    wzStep_name: 'नाव',
    wzStep_living: 'जिवंत स्थिती',
    wzStep_dates: 'जन्म',
    wzStep_more: 'अधिक माहिती (ऐच्छिक)',
    wzSexQ: 'ही व्यक्ती पुरुष, स्त्री की अज्ञात?',
    wzLivingQ: 'ही व्यक्ती जिवंत आहे का?',
    wzDatesQ: 'जन्म केव्हा आणि कुठे झाला?',
    wzMoreQ: 'फोटोची लिंक किंवा थोडक्यात चरित्र असल्यास जोडा.',
    wzSuggested: 'नात्यावरून सुचवलेले',
    male: 'पुरुष',
    female: 'स्त्री',
    unknownSex: 'अज्ञात',
    living: 'जिवंत',
    deceased: 'दिवंगत',
    unknownStatus: 'अज्ञात',
    next: 'पुढे',
    skip: 'वगळा',
    skipped: 'वगळले',
    save: 'जतन करा',
    cancel: 'रद्द करा',
    change: 'बदला',
    given: 'पहिले (आणि मधले) नाव',
    surname: 'आडनाव',
    marathiNames: 'मराठी नावे',
    mrSpelling: 'मराठी',
    editMrSpelling: 'मराठी स्पेलिंग बदला',
    hideMrSpelling: 'मराठी स्पेलिंग लपवा',
    mrPending: 'टाइप करताच दिसेल',
    editSurname: 'आडनाव बदला',
    noSurname: 'आडनाव अजून नाही',
    maiden: 'माहेरचे आडनाव',
    titlesSection: 'टोपणनाव, उपाधी व प्रत्यय',
    prefix: 'उपाधी (उदा. डॉ.)',
    suffix: 'प्रत्यय (उदा. Jr.)',
    nickname: 'टोपणनाव',
    suggest: 'सुचवा',
    suggestAgain: 'पुन्हा सुचवा',
    suggestMenu: '{field} साठी स्पेलिंग सूचना',
    givenMr: 'मराठी पहिले नाव',
    surnameMr: 'मराठी आडनाव',
    birthDate: 'जन्म तारीख',
    birthPlace: 'जन्म ठिकाण',
    photoUrl: 'फोटोची लिंक',
    bio: 'चरित्र',
    deathDate: 'मृत्यू तारीख',
    deathPlace: 'मृत्यू ठिकाण',
    deathCause: 'मृत्यूचे कारण',
    saveNeedsName: 'जतन करण्यासाठी पहिले नाव लिहा.',
    saveReady: 'आता जतन करू शकता किंवा अधिक माहिती जोडू शकता.',
    born: 'जन्म {date}',
    bornIn: 'जन्म {place}',
    died: 'मृत्यू {date}',
    diedIn: 'मृत्यू {place}',
    photoAdded: 'फोटो जोडला',
    added: '{name} जोडले',
    sec_identity: 'ओळख',
    sec_marathi: 'मराठी नावे',
    sec_birth: 'जन्म',
    sec_status: 'स्थिती आणि मृत्यू',
    sec_portrait: 'फोटो आणि चरित्र',
    sec_contact: 'संपर्क',
    sec_family: 'कौटुंबिक नाती',
    empty_identity: 'नाव जोडा',
    empty_marathi: 'मराठी नावे जोडा',
    empty_birth: 'जन्माची माहिती जोडा',
    empty_status: 'स्थिती जोडा',
    empty_portrait: 'फोटो किंवा चरित्र जोडा',
    empty_contact: 'ईमेल पत्ता जोडा',
    empty_family: 'अजून कौटुंबिक नाती नाहीत',
    editSection: '{section} संपादित करा',
    closeSection: '{section} बंद करा',
    editing: 'संपादन: {sections}',
    tapToEdit: 'संपादित करा',
    parents: 'पालक {n}',
    spouses: 'जोडीदार {n}',
    children: 'अपत्ये {n}',
    wizardRegion: 'नातेवाईक टप्प्याटप्प्याने जोडा',
    stepDone: '{step}: {summary}. बदलण्यासाठी टॅप करा.'
  }
};

/** Label lookup: Marathi when the UI is mr, English otherwise (hi falls back to en). */
// Name prefixes (titles). Stored as typed in person.prefix (English or
// Marathi); shown in the UI language. An English title maps to its usual
// Marathi form, and a Marathi title maps back for the English UI.
const PREFIX_MR = {
  dr: 'डॉ.', doctor: 'डॉ.', prof: 'प्रा.', professor: 'प्रा.', adv: 'ॲड.', advocate: 'ॲड.',
  er: 'इं.', eng: 'इं.', engr: 'इं.', capt: 'कॅप्टन', captain: 'कॅप्टन',
  shri: 'श्री.', sri: 'श्री.', shree: 'श्री.', mr: 'श्री.',
  smt: 'श्रीमती', shrimati: 'श्रीमती', mrs: 'सौ.', ms: 'कु.', miss: 'कु.', kum: 'कु.'
};
const PREFIX_EN = {
  'डॉ': 'Dr.', 'प्रा': 'Prof.', 'ॲड': 'Adv.', 'अ‍ॅड': 'Adv.', 'अॅड': 'Adv.', 'इं': 'Er.', 'कॅप्टन': 'Capt.',
  'श्री': 'Shri', 'श्रीमती': 'Smt.', 'सौ': 'Mrs.', 'कु': 'Miss'
};
export const PREFIX_SUGGESTIONS = {
  en: ['Dr.', 'Prof.', 'Adv.', 'Er.', 'Capt.', 'Shri', 'Smt.', 'Mr.', 'Mrs.', 'Ms.', 'Miss'],
  mr: ['डॉ.', 'प्रा.', 'ॲड.', 'इं.', 'कॅप्टन', 'श्री.', 'श्रीमती', 'सौ.', 'कु.']
};
export const SUFFIX_SUGGESTIONS = ['Jr.', 'Sr.', 'II', 'III', 'IV', 'Ph.D.', 'M.D.'];
const DEVANAGARI = /[\u0900-\u097F]/;

/** The prefix as shown in the UI language: 'Dr.' -> 'डॉ.' in Marathi,
 * 'डॉ.' -> 'Dr.' in English; anything unknown is shown as typed. */
export function prefixLabel(prefix, lang) {
  const raw = String(prefix == null ? '' : prefix).trim().replace(/\s+/g, ' ');
  if (!raw) return '';
  const key = raw.replace(/[.\s]+$/u, '').trim();
  if (DEVANAGARI.test(raw)) {
    if (lang === 'mr') return raw;
    return PREFIX_EN[key] || raw;
  }
  if (lang !== 'mr') return raw;
  return PREFIX_MR[key.toLowerCase()] || raw;
}

/** "डॉ. रवि पाटील" / "Dr. Ravi Patil": a display name with the prefix in front.
 * Does not add it twice when the name already starts with it. */
export function nameWithPrefix(person, name, lang) {
  const base = String(name || '').trim();
  const pre = prefixLabel(person && person.prefix, lang);
  if (!pre) return base;
  if (!base) return pre;
  if (base === pre || base.startsWith(pre + ' ')) return base;
  return `${pre} ${base}`;
}

/** Short summary for the closed "Nickname, title & suffix" group. */
export function titlesSummary(values, lang) {
  const v = values || {};
  const bits = [prefixLabel(v.prefix, lang), clean(v.suffix)].filter(Boolean);
  const nick = lang === 'mr' ? clean(v.nicknameMr) || clean(v.nickname) : clean(v.nickname);
  if (nick) bits.push(`“${nick}”`);
  return bits.join(' · ');
}

export function wt(key, lang, vars) {
  const dict = STRINGS[lang] || STRINGS.en;
  let s = dict[key] != null ? dict[key] : (STRINGS.en[key] != null ? STRINGS.en[key] : key);
  if (vars) {
    for (const k of Object.keys(vars)) s = s.split('{' + k + '}').join(vars[k] == null ? '' : String(vars[k]));
  }
  return s;
}

export function sexLabel(sex, lang) {
  if (sex === 'M') return wt('male', lang);
  if (sex === 'F') return wt('female', lang);
  return wt('unknownSex', lang);
}

export function livingLabel(status, lang) {
  if (status === 'deceased') return wt('deceased', lang);
  if (status === 'unknown') return wt('unknownStatus', lang);
  return wt('living', lang);
}

const clean = (v) => String(v == null ? '' : v).trim();

/** Sex implied by the relationship being added ('' when nothing is implied). */
export function impliedSexForRelation(relType, anchor, state) {
  if (relType === 'spouse') {
    if (anchor && anchor.sex === 'M') return 'F';
    if (anchor && anchor.sex === 'F') return 'M';
    return '';
  }
  if (relType === 'parent') {
    const anchorId = anchor && anchor.id;
    const fams = Object.values((state && state.families) || {});
    const persons = (state && state.persons) || {};
    const fam = fams.find((f) => f && (f.children || []).some((c) => c && c.personId === anchorId));
    if (fam) {
      const ids = [fam.partner1Id, fam.partner2Id].filter(Boolean);
      if (ids.length === 1) {
        const other = persons[ids[0]];
        if (other && other.sex === 'M') return 'F';
        if (other && other.sex === 'F') return 'M';
        return '';
      }
      if (ids.length >= 2) return '';
    }
    return 'M';
  }
  return '';
}

/** Living status suggested by the relationship ('' when no sensible guess). */
export function impliedLivingForRelation(relType, anchor) {
  if (relType === 'child') return 'living';
  if ((relType === 'spouse' || relType === 'sibling') && anchor && anchor.livingStatus === 'living') return 'living';
  return '';
}

export function createWizardState(anchorId, relType, preset = {}) {
  const values = {
    sex: preset.sex || '',
    given: '',
    surname: clean(preset.surname),
    givenMr: '',
    surnameMr: clean(preset.surnameMr),
    livingStatus: preset.livingStatus || '',
    birthDate: '',
    birthPlace: '',
    photoUrl: '',
    bio: '',
    deathDate: '',
    deathPlace: '',
    deathCause: '',
    prefix: '',
    suffix: '',
    nickname: '',
    mrManual: {}
  };
  return {
    anchorId,
    relType,
    values,
    initial: JSON.stringify(values),
    presetSex: preset.sex || '',
    presetLiving: preset.livingStatus || '',
    status: {},
    touched: {},
    active: 'sex',
    focusStep: 'sex'
  };
}

export function stepIsFilled(step, values) {
  const v = values || {};
  if (step === 'sex') return v.sex === 'M' || v.sex === 'F' || v.sex === 'U';
  if (step === 'name') return Boolean(clean(v.given));
  if (step === 'living') return v.livingStatus === 'living' || v.livingStatus === 'deceased' || v.livingStatus === 'unknown';
  if (step === 'dates') {
    return Boolean(clean(v.birthDate) || clean(v.birthPlace));
  }
  if (step === 'more') {
    return Boolean(clean(v.photoUrl) || clean(v.bio) || clean(v.deathDate) || clean(v.deathPlace) || clean(v.deathCause));
  }
  return false;
}

/** First step that is neither done nor skipped (null when every step is settled). */
export function frontierStep(wiz) {
  for (const s of WIZARD_STEPS) if (!wiz.status[s]) return s;
  return null;
}

/** Mark a step done ('filled') or 'skipped', then open the next unsettled step. */
export function completeStep(wiz, step, how) {
  if (!WIZARD_STEPS.includes(step)) return wiz;
  if (how === 'filled' && !stepIsFilled(step, wiz.values)) return wiz;
  wiz.status[step] = how === 'skipped' ? 'skipped' : 'filled';
  if (how === 'skipped') {
    if (step === 'sex' && !stepIsFilled('sex', wiz.values)) wiz.values.sex = '';
    if (step === 'living' && !stepIsFilled('living', wiz.values)) wiz.values.livingStatus = 'unknown';
  }
  wiz.active = frontierStep(wiz);
  wiz.focusStep = wiz.active;
  return wiz;
}

/** Re-open a finished step (tapping its summary chip). */
export function reopenStep(wiz, step) {
  if (!WIZARD_STEPS.includes(step) || !wiz.status[step]) return wiz;
  wiz.active = step;
  wiz.focusStep = step;
  return wiz;
}

/** Steps to draw, each with how it shows: 'done' (chip), 'active' (form). Later
 * steps stay hidden until the one before them is settled. */
export function visibleSteps(wiz) {
  const out = [];
  for (const s of WIZARD_STEPS) {
    if (s === wiz.active) out.push({ step: s, mode: 'active' });
    else if (wiz.status[s]) out.push({ step: s, mode: 'done' });
    else break;
  }
  // A re-opened earlier step keeps later settled steps visible as chips.
  if (wiz.active && wiz.status[wiz.active]) {
    const seen = new Set(out.map((o) => o.step));
    for (const s of WIZARD_STEPS) {
      if (!seen.has(s) && wiz.status[s]) out.push({ step: s, mode: 'done' });
    }
    out.sort((a, b) => WIZARD_STEPS.indexOf(a.step) - WIZARD_STEPS.indexOf(b.step));
  }
  return out;
}

export function canSaveWizard(wiz) {
  return Boolean(wiz && clean(wiz.values.given));
}

export function wizardIsDirty(wiz) {
  if (!wiz) return false;
  const now = JSON.stringify(wiz.values);
  return now !== wiz.initial;
}

function joinDot(parts) {
  return parts.map(clean).filter(Boolean).join(' · ');
}

/** "Born 12 Mar 1950, Pune" style line (formatDate formats the stored date). */
export function birthLine(date, place, lang, formatDate) {
  const d = clean(date) ? (formatDate ? formatDate(date) : clean(date)) : '';
  const p = clean(place);
  if (d && p) return wt('born', lang, { date: d }) + ', ' + p;
  if (d) return wt('born', lang, { date: d });
  if (p) return wt('bornIn', lang, { place: p });
  return '';
}

export function deathLine(date, place, lang, formatDate) {
  const d = clean(date) ? (formatDate ? formatDate(date) : clean(date)) : '';
  const p = clean(place);
  if (d && p) return wt('died', lang, { date: d }) + ', ' + p;
  if (d) return wt('died', lang, { date: d });
  if (p) return wt('diedIn', lang, { place: p });
  return '';
}

/** One-line plain-text summary of a settled wizard step. */
export function wizardStepSummary(step, wiz, lang, ctx = {}) {
  const v = wiz.values;
  if (wiz.status[step] === 'skipped' && !stepIsFilled(step, v)) return wt('skipped', lang);
  if (step === 'sex') return sexLabel(v.sex, lang);
  if (step === 'name') {
    const latin = [prefixLabel(v.prefix, 'en'), clean(v.given), clean(v.surname), clean(v.suffix)].filter(Boolean).join(' ');
    const mrCore = [clean(v.givenMr), clean(v.surnameMr)].filter(Boolean).join(' ');
    const mr = mrCore ? [prefixLabel(v.prefix, 'mr'), mrCore, clean(v.suffix)].filter(Boolean).join(' ') : '';
    const nick = clean(v.nickname) ? `“${clean(v.nickname)}”` : '';
    return joinDot([latin, mr && mr !== latin ? mr : '', nick]);
  }
  if (step === 'living') return livingLabel(v.livingStatus, lang);
  if (step === 'dates') {
    return birthLine(v.birthDate, v.birthPlace, lang, ctx.formatDate) || wt('skipped', lang);
  }
  if (step === 'more') {
    const bits = [];
    if (clean(v.photoUrl)) bits.push(wt('photoAdded', lang));
    if (clean(v.bio)) bits.push(clean(v.bio).slice(0, 48) + (clean(v.bio).length > 48 ? '…' : ''));
    if (v.livingStatus === 'deceased') bits.push(deathLine(v.deathDate, v.deathPlace, lang, ctx.formatDate));
    return joinDot(bits) || wt('skipped', lang);
  }
  return '';
}

function findEvent(person, type) {
  return ((person && person.events) || []).find((e) => e && e.type === type) || null;
}

/** Plain-text summary for a closed edit-panel section, or { empty: true, text }
 * with the "Add …" prompt when the section has nothing yet. */
export function sectionSummary(section, person, lang, ctx = {}) {
  const p = person || {};
  const fmt = ctx.formatDate;
  const out = (text) => (clean(text) ? { empty: false, text: clean(text) } : { empty: true, text: wt('empty_' + section, lang) });
  if (section === 'identity') {
    // Marathi UI reads the Marathi spelling (falling back to the English one).
    const mrUi = lang === 'mr';
    const pick = (latin, mr) => (mrUi ? clean(p[mr]) || clean(p[latin]) : clean(p[latin]));
    const name = [prefixLabel(p.prefix, lang), pick('given', 'givenMr'), pick('surname', 'surnameMr'), clean(p.suffix)].filter(Boolean).join(' ');
    const nickText = pick('nickname', 'nicknameMr');
    const nick = nickText ? `“${nickText}”` : '';
    const maidenText = pick('altName', 'altNameMr');
    const maiden = maidenText ? `(${maidenText})` : '';
    const who = [name, nick, maiden].filter(Boolean).join(' ');
    if (!who) return out('');
    return out(joinDot([who, sexLabel(p.sex, lang), livingLabel(p.livingStatus === 'deceased' || p.livingStatus === 'unknown' ? p.livingStatus : 'living', lang)]));
  }
  if (section === 'marathi') {
    const name = [clean(p.givenMr), clean(p.surnameMr)].filter(Boolean).join(' ');
    const nick = clean(p.nicknameMr) ? `“${clean(p.nicknameMr)}”` : '';
    const maiden = clean(p.altNameMr) ? `(${clean(p.altNameMr)})` : '';
    return out([name, nick, maiden].filter(Boolean).join(' '));
  }
  if (section === 'birth') {
    const birt = findEvent(p, 'BIRT') || {};
    return out(birthLine(birt.date, birt.place, lang, fmt));
  }
  if (section === 'status') {
    const st = p.livingStatus === 'deceased' || p.livingStatus === 'unknown' || p.livingStatus === 'living' ? p.livingStatus : '';
    if (!st) return out('');
    if (st !== 'deceased') return out(livingLabel(st, lang));
    const deat = findEvent(p, 'DEAT') || {};
    return out(joinDot([livingLabel(st, lang), deathLine(deat.date, deat.place, lang, fmt), clean(deat.cause)]));
  }
  if (section === 'portrait') {
    const bits = [];
    if (clean(p.photoUrl)) bits.push(wt('photoAdded', lang));
    const bio = clean(p.bio);
    if (bio) bits.push(bio.length > 60 ? bio.slice(0, 60) + '…' : bio);
    return out(joinDot(bits));
  }
  if (section === 'contact') {
    return out(joinDot((p.emails || []).slice(0, 2)));
  }
  if (section === 'family') {
    const c = ctx.familyCounts || {};
    const bits = [];
    if (c.parents) bits.push(wt('parents', lang, { n: c.parents }));
    if (c.spouses) bits.push(wt('spouses', lang, { n: c.spouses }));
    if (c.children) bits.push(wt('children', lang, { n: c.children }));
    return out(joinDot(bits));
  }
  return out('');
}

/** Normalise a remembered open/closed map to known section names only. */
export function normalizeSectionOpenMap(map) {
  const out = {};
  const src = map && typeof map === 'object' ? map : DEFAULT_EDIT_SECTIONS_OPEN;
  for (const s of EDIT_SECTIONS) if (src[s]) out[s] = true;
  return out;
}

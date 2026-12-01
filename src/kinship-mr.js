/**
 * Marathi kinship calculator (phase 1).
 * Path → pattern encoder (F/M/B/Z/S/D/H/W with sibling compression),
 * term table, grammatical sentence/label, and reliable birth-date age prefixes.
 *
 * This module is language data + pure helpers. It does not read the tree UI.
 */
export const EXTENDED_RELATIVE_MR = 'इतर नातेवाईक';

/**
 * Self-referential inspector / banner / print label in Marathi.
 * तुम्ही is used when sex is known: हे for male, ह्या for female (not ही).
 * Unknown, blank, or neutral sex uses respectful आपण: हे आपण आहात.
 */
export function formatMarathiSelfLabel(sex) {
  const s = String(sex == null || sex === '' ? 'U' : sex).toUpperCase().charAt(0);
  if (s === 'F') return 'ह्या तुम्ही आहात';
  if (s === 'M') return 'हे तुम्ही आहात';
  return 'हे आपण आहात';
}

function isSelfKinship(opts = {}) {
  if (String(opts.englishTitle || '').toLowerCase() === 'self') return true;
  if (opts.fromId && opts.toId && opts.fromId === opts.toId) return true;
  if (Array.isArray(opts.pathIds) && opts.pathIds.length === 1) return true;
  return false;
}

function selfSexFromOpts(opts = {}) {
  return opts.toSex != null && opts.toSex !== '' ? opts.toSex : opts.fromSex;
}

function letterStep(dir, sex) {
  const s = String(sex || 'U').toUpperCase().charAt(0);
  if (dir === 'up') {
    if (s === 'M') return 'F';
    if (s === 'F') return 'M';
    return 'P';
  }
  if (dir === 'down') {
    if (s === 'M') return 'S';
    if (s === 'F') return 'D';
    return 'C';
  }
  if (dir === 'spouse') {
    if (s === 'M') return 'H';
    if (s === 'F') return 'W';
    return 'E';
  }
  return null;
}

function compressSiblingLetters(letters) {
  let cur = Array.isArray(letters) ? letters.slice() : [];
  while (cur.length) {
    const next = [];
    for (let i = 0; i < cur.length; i += 1) {
      const a = cur[i];
      const b = cur[i + 1];
      if ((a === 'F' || a === 'M' || a === 'P') && (b === 'S' || b === 'D')) {
        next.push(b === 'S' ? 'B' : 'Z');
        i += 1;
      } else {
        next.push(a);
      }
    }
    if (next.join('.') === cur.join('.')) return next;
    cur = next;
  }
  return cur;
}

/**
 * Convert a BFS kinship path (as produced by computeKinship) to a dotted
 * pattern such as "M.B.S" or "F.F".
 * @param {Array<{id: string, dir?: string|null}>} path
 * @param {(id: string) => string} getSex
 */
export function encodeKinshipPattern(path, getSex) {
  if (!Array.isArray(path) || path.length < 2) return '';
  const letters = [];
  for (let i = 1; i < path.length; i += 1) {
    const step = path[i] || {};
    const sex = typeof getSex === 'function' ? getSex(step.id) : step.sex;
    const letter = letterStep(step.dir, sex);
    if (letter) letters.push(letter);
  }
  return compressSiblingLetters(letters).join('.');
}

export function compressKinshipLetters(letters) {
  return compressSiblingLetters(letters);
}

export function stepKinshipLetter(dir, sex) {
  return letterStep(dir, sex);
}


function term(row) {
  const out = {
    pattern: row.pattern,
    term: row.term,
    oblique: row.oblique,
    romanTerm: row.romanTerm,
    romanOblique: row.romanOblique,
    gender: row.gender,
    gen: row.gen
  };
  if (row.respectful) out.respectful = true;
  if (row.english) out.english = row.english;
  if (row.flag) out.flag = row.flag;
  if (row.alts && row.alts.length) out.alts = row.alts;
  if (row.possessiveChain) out.possessiveChain = true;
  return out;
}

const ALT_PATI = [{ term: 'पती', oblique: 'पती', romanTerm: 'pati', romanOblique: 'pati' }];
const ALT_PATNI = [{ term: 'पत्नी', oblique: 'पत्नी', romanTerm: 'patni', romanOblique: 'patni' }];
const ALT_ATTEMAMA = [
  { term: 'मामा', oblique: 'मामां', romanTerm: 'mama', romanOblique: 'maman' },
  { term: 'आतोबा', oblique: 'आतोबां', romanTerm: 'atoba', romanOblique: 'atoban' }
];
const ALT_MAVASA = [{ term: 'मावसा', oblique: 'मावसां', romanTerm: 'mavsa', romanOblique: 'mavsan' }];
const ALT_CHULAT_MAVASA = [{ term: 'चुलत मावसा', oblique: 'चुलत मावसां', romanTerm: 'chulat mavsa', romanOblique: 'chulat mavsan' }];
const ALT_PUTANA = [{ term: 'भाचा', oblique: 'भाच्या', romanTerm: 'bhacha', romanOblique: 'bhachya' }];
const ALT_PUTANI = [{ term: 'भाची', oblique: 'भाची', romanTerm: 'bhachi', romanOblique: 'bhachi' }];

function linealEnglish(pattern) {
  const names = { F: 'father', M: 'mother' };
  return String(pattern).split('.').map((l, i) => (i === 0 ? names[l] : "s " + names[l])).join("'") || pattern;
}

function allLetterCombos(depth) {
  const out = [];
  const rec = (cur) => {
    if (cur.length === depth) { out.push(cur.join('.')); return; }
    rec(cur.concat('F'));
    rec(cur.concat('M'));
  };
  rec([]);
  return out;
}

function generatedLinealTerms() {
  const rows = [];
  const great = {
    M: { term: 'पणजोबा', oblique: 'पणजोबां', romanTerm: 'panjoba', romanOblique: 'panjoban', gender: 'M' },
    F: { term: 'पणजी', oblique: 'पणजीं', romanTerm: 'panji', romanOblique: 'panjin', gender: 'F' }
  };
  const gg = {
    M: { term: 'खापरपणजोबा', oblique: 'खापरपणजोबां', romanTerm: 'khaparpanjoba', romanOblique: 'khaparpanjoban', gender: 'M' },
    F: { term: 'खापरपणजी', oblique: 'खापरपणजीं', romanTerm: 'khaparpanji', romanOblique: 'khaparpanjin', gender: 'F' }
  };
  for (const p of allLetterCombos(3)) {
    const sex = p.endsWith('F') ? 'M' : 'F';
    const t = great[sex];
    const kind = sex === 'M' ? 'great-grandfather' : 'great-grandmother';
    rows.push(term({ pattern: p, ...t, gen: 3, respectful: true, english: `${linealEnglish(p)} (${kind})` }));
  }
  for (const p of allLetterCombos(4)) {
    const sex = p.endsWith('F') ? 'M' : 'F';
    const t = gg[sex];
    const kind = sex === 'M' ? 'great-great-grandfather' : 'great-great-grandmother';
    rows.push(term({ pattern: p, ...t, gen: 4, respectful: true, english: `${linealEnglish(p)} (${kind})` }));
  }
  return rows;
}

// Terms follow the user's review (t172u–t174u, and चुलत terms from t207u–t210u). His wording wins.
const MANUAL_TERMS = [
  // Parents
  term({ pattern: 'F', term: 'वडील', oblique: 'वडिलां', romanTerm: 'vadil', romanOblique: 'vadilan', gender: 'M', gen: 1, respectful: true, english: 'father' }),
  term({ pattern: 'M', term: 'आई', oblique: 'आई', romanTerm: 'aai', romanOblique: 'aai', gender: 'F', gen: 1, respectful: true, english: 'mother' }),

  // Grandparents
  term({ pattern: 'F.F', term: 'आजोबा', oblique: 'आजोबां', romanTerm: 'ajoba', romanOblique: 'ajoban', gender: 'M', gen: 2, respectful: true, english: "father's father (paternal grandfather)" }),
  term({ pattern: 'F.M', term: 'आजी', oblique: 'आजीं', romanTerm: 'aaji', romanOblique: 'aajin', gender: 'F', gen: 2, respectful: true, english: "father's mother (paternal grandmother)" }),
  term({ pattern: 'M.F', term: 'नाना', oblique: 'नानां', romanTerm: 'nana', romanOblique: 'nanan', gender: 'M', gen: 2, respectful: true, english: "mother's father (maternal grandfather)" }),
  term({ pattern: 'M.M', term: 'नानी', oblique: 'नानीं', romanTerm: 'nani', romanOblique: 'nanin', gender: 'F', gen: 2, respectful: true, english: "mother's mother (maternal grandmother)" }),

  // Grandfather's / grandmother's siblings (generation +2 collaterals)
  term({ pattern: 'F.F.B', term: 'चुलत आजोबा', oblique: 'चुलत आजोबां', romanTerm: 'chulat ajoba', romanOblique: 'chulat ajoban', gender: 'M', gen: 2, respectful: true, english: "father's father's brother (paternal grandfather's brother)" }),
  term({ pattern: 'F.F.B.W', term: 'चुलत आजी', oblique: 'चुलत आजीं', romanTerm: 'chulat aaji', romanOblique: 'chulat aajin', gender: 'F', gen: 2, respectful: true, english: "father's father's brother's wife" }),
  term({ pattern: 'F.M.B', term: 'मामे आजोबा', oblique: 'मामे आजोबां', romanTerm: 'mame ajoba', romanOblique: 'mame ajoban', gender: 'M', gen: 2, respectful: true, english: "father's mother's brother (father's maternal uncle)" }),
  term({ pattern: 'F.M.B.W', term: 'मामी आजी', oblique: 'मामी आजीं', romanTerm: 'mami aaji', romanOblique: 'mami aajin', gender: 'F', gen: 2, respectful: true, english: "father's mother's brother's wife" }),
  term({ pattern: 'F.M.Z', term: 'मावस आजी', oblique: 'मावस आजीं', romanTerm: 'mavas aaji', romanOblique: 'mavas aajin', gender: 'F', gen: 2, respectful: true, english: "father's mother's sister (father's maternal aunt)" }),
  term({ pattern: 'F.M.Z.H', term: 'मावस आजोबा', oblique: 'मावस आजोबां', romanTerm: 'mavas ajoba', romanOblique: 'mavas ajoban', gender: 'M', gen: 2, respectful: true, english: "father's mother's sister's husband" }),
  term({ pattern: 'F.F.Z', term: 'आत्या आजी', oblique: 'आत्या आजीं', romanTerm: 'atya aaji', romanOblique: 'atya aajin', gender: 'F', gen: 2, respectful: true, english: "father's father's sister (paternal grandfather's sister)" }),
  term({ pattern: 'M.F.Z', term: 'आत्या आजी', oblique: 'आत्या आजीं', romanTerm: 'atya aaji', romanOblique: 'atya aajin', gender: 'F', gen: 2, respectful: true, english: "mother's father's sister (maternal grandfather's sister)" }),
  term({ pattern: 'F.F.Z.H', term: 'आत्येकाका आजोबा', oblique: 'आत्येकाका आजोबां', romanTerm: 'atyekaka ajoba', romanOblique: 'atyekaka ajoban', gender: 'M', gen: 2, respectful: true, english: "father's father's sister's husband" }),
  term({ pattern: 'M.F.Z.H', term: 'आत्येकाका आजोबा', oblique: 'आत्येकाका आजोबां', romanTerm: 'atyekaka ajoba', romanOblique: 'atyekaka ajoban', gender: 'M', gen: 2, respectful: true, english: "mother's father's sister's husband" }),
  term({ pattern: 'M.F.B', term: 'चुलत नाना', oblique: 'चुलत नानां', romanTerm: 'chulat nana', romanOblique: 'chulat nanan', gender: 'M', gen: 2, respectful: true, english: "mother's father's brother (maternal grandfather's brother)" }),
  term({ pattern: 'M.F.B.W', term: 'चुलत नानी', oblique: 'चुलत नानीं', romanTerm: 'chulat nani', romanOblique: 'chulat nanin', gender: 'F', gen: 2, respectful: true, english: "mother's father's brother's wife" }),

  // Uncles / aunts and their spouses
  term({ pattern: 'F.B', term: 'काका', oblique: 'काकां', romanTerm: 'kaka', romanOblique: 'kakan', gender: 'M', gen: 1, respectful: true, english: "father's brother (paternal uncle)" }),
  term({ pattern: 'F.B.W', term: 'काकू', oblique: 'काकू', romanTerm: 'kaku', romanOblique: 'kaku', gender: 'F', gen: 1, respectful: true, english: "father's brother's wife" }),
  term({ pattern: 'F.Z', term: 'आत्या', oblique: 'आत्या', romanTerm: 'atya', romanOblique: 'atya', gender: 'F', gen: 1, respectful: true, english: "father's sister (paternal aunt)" }),
  term({ pattern: 'F.Z.H', term: 'आत्तेमामा', oblique: 'आत्तेमामां', romanTerm: 'attemama', romanOblique: 'attemaman', gender: 'M', gen: 1, respectful: true, english: "father's sister's husband", alts: ALT_ATTEMAMA }),
  term({ pattern: 'M.B', term: 'मामा', oblique: 'मामां', romanTerm: 'mama', romanOblique: 'maman', gender: 'M', gen: 1, respectful: true, english: "mother's brother (maternal uncle)" }),
  term({ pattern: 'M.B.W', term: 'मामी', oblique: 'मामी', romanTerm: 'mami', romanOblique: 'mami', gender: 'F', gen: 1, respectful: true, english: "mother's brother's wife" }),
  term({ pattern: 'M.Z', term: 'मावशी', oblique: 'मावशी', romanTerm: 'mavashi', romanOblique: 'mavashi', gender: 'F', gen: 1, respectful: true, english: "mother's sister (maternal aunt)" }),
  term({ pattern: 'M.Z.H', term: 'काका (मावसा)', oblique: 'काकां (मावसां)', romanTerm: 'kaka (mavsa)', romanOblique: 'kakan (mavsan)', gender: 'M', gen: 1, respectful: true, english: "mother's sister's husband", alts: ALT_MAVASA }),

  // Parents' cousins (चुलत) and their spouses
  term({ pattern: 'F.F.B.S', term: 'चुलत काका', oblique: 'चुलत काकां', romanTerm: 'chulat kaka', romanOblique: 'chulat kakan', gender: 'M', gen: 1, respectful: true, english: "father's father's brother's son (father's paternal cousin)" }),
  term({ pattern: 'F.F.B.S.W', term: 'चुलत काकू', oblique: 'चुलत काकू', romanTerm: 'chulat kaku', romanOblique: 'chulat kaku', gender: 'F', gen: 1, respectful: true, english: "father's father's brother's son's wife" }),
  term({ pattern: 'F.F.B.D', term: 'चुलत आत्या', oblique: 'चुलत आत्या', romanTerm: 'chulat atya', romanOblique: 'chulat atya', gender: 'F', gen: 1, respectful: true, english: "father's father's brother's daughter (father's paternal cousin)" }),
  term({ pattern: 'F.F.B.D.H', term: 'चुलत आत्तेमामा', oblique: 'चुलत आत्तेमामां', romanTerm: 'chulat attemama', romanOblique: 'chulat attemaman', gender: 'M', gen: 1, respectful: true, english: "father's father's brother's daughter's husband", alts: ALT_ATTEMAMA }),
  term({ pattern: 'M.F.B.S', term: 'चुलत मामा', oblique: 'चुलत मामां', romanTerm: 'chulat mama', romanOblique: 'chulat maman', gender: 'M', gen: 1, respectful: true, english: "mother's father's brother's son (mother's paternal cousin)" }),
  term({ pattern: 'M.F.B.S.W', term: 'चुलत मामी', oblique: 'चुलत मामी', romanTerm: 'chulat mami', romanOblique: 'chulat mami', gender: 'F', gen: 1, respectful: true, english: "mother's father's brother's son's wife" }),
  term({ pattern: 'M.F.B.D', term: 'चुलत मावशी', oblique: 'चुलत मावशी', romanTerm: 'chulat mavashi', romanOblique: 'chulat mavashi', gender: 'F', gen: 1, respectful: true, english: "mother's father's brother's daughter (mother's paternal cousin)" }),
  term({ pattern: 'M.F.B.D.H', term: 'चुलत काका (चुलत मावसा)', oblique: 'चुलत काकां (चुलत मावसां)', romanTerm: 'chulat kaka (chulat mavsa)', romanOblique: 'chulat kakan (chulat mavsan)', gender: 'M', gen: 1, respectful: true, english: "mother's father's brother's daughter's husband", alts: ALT_CHULAT_MAVASA }),

  // Siblings
  term({ pattern: 'B', term: 'भाऊ', oblique: 'भावा', romanTerm: 'bhau', romanOblique: 'bhava', gender: 'M', gen: 0, english: 'brother' }),
  term({ pattern: 'Z', term: 'बहीण', oblique: 'बहिणी', romanTerm: 'bahin', romanOblique: 'bahini', gender: 'F', gen: 0, english: 'sister' }),

  // Children and grandchildren
  term({ pattern: 'S', term: 'मुलगा', oblique: 'मुला', romanTerm: 'mulga', romanOblique: 'mula', gender: 'M', gen: -1, english: 'son' }),
  term({ pattern: 'D', term: 'मुलगी', oblique: 'मुली', romanTerm: 'mulgi', romanOblique: 'muli', gender: 'F', gen: -1, english: 'daughter' }),
  term({ pattern: 'S.S', term: 'नातू', oblique: 'नातवा', romanTerm: 'natu', romanOblique: 'natva', gender: 'M', gen: -2, english: "son's son (grandson)" }),
  term({ pattern: 'D.S', term: 'नातू', oblique: 'नातवा', romanTerm: 'natu', romanOblique: 'natva', gender: 'M', gen: -2, english: "daughter's son (grandson)" }),
  term({ pattern: 'S.D', term: 'नात', oblique: 'नाती', romanTerm: 'nat', romanOblique: 'nati', gender: 'F', gen: -2, english: "son's daughter (granddaughter)" }),
  term({ pattern: 'D.D', term: 'नात', oblique: 'नाती', romanTerm: 'nat', romanOblique: 'nati', gender: 'F', gen: -2, english: "daughter's daughter (granddaughter)" }),

  // Nephews / nieces
  term({ pattern: 'B.S', term: 'पुतणा', oblique: 'पुतण्या', romanTerm: 'putana', romanOblique: 'putanya', gender: 'M', gen: -1, english: "brother's son (nephew)", alts: ALT_PUTANA }),
  term({ pattern: 'B.D', term: 'पुतणी', oblique: 'पुतणी', romanTerm: 'putani', romanOblique: 'putani', gender: 'F', gen: -1, english: "brother's daughter (niece)", alts: ALT_PUTANI }),
  term({ pattern: 'Z.S', term: 'भाचा', oblique: 'भाच्या', romanTerm: 'bhacha', romanOblique: 'bhachya', gender: 'M', gen: -1, english: "sister's son (nephew)" }),
  term({ pattern: 'Z.D', term: 'भाची', oblique: 'भाची', romanTerm: 'bhachi', romanOblique: 'bhachi', gender: 'F', gen: -1, english: "sister's daughter (niece)" }),

  // First cousins — spacing follows the user's list
  term({ pattern: 'F.B.S', term: 'चुलत भाऊ', oblique: 'चुलत भावा', romanTerm: 'chulat bhau', romanOblique: 'chulat bhava', gender: 'M', gen: 0, english: "father's brother's son" }),
  term({ pattern: 'F.B.D', term: 'चुलत बहीण', oblique: 'चुलत बहिणी', romanTerm: 'chulat bahin', romanOblique: 'chulat bahini', gender: 'F', gen: 0, english: "father's brother's daughter" }),
  term({ pattern: 'F.Z.S', term: 'आत्ये भाऊ', oblique: 'आत्ये भावा', romanTerm: 'atye bhau', romanOblique: 'atye bhava', gender: 'M', gen: 0, english: "father's sister's son" }),
  term({ pattern: 'F.Z.D', term: 'आत्ये बहीण', oblique: 'आत्ये बहिणी', romanTerm: 'atye bahin', romanOblique: 'atye bahini', gender: 'F', gen: 0, english: "father's sister's daughter" }),
  term({ pattern: 'M.B.S', term: 'मामे भाऊ', oblique: 'मामे भावा', romanTerm: 'mame bhau', romanOblique: 'mame bhava', gender: 'M', gen: 0, english: "mother's brother's son" }),
  term({ pattern: 'M.B.D', term: 'मामे बहीण', oblique: 'मामे बहिणी', romanTerm: 'mame bahin', romanOblique: 'mame bahini', gender: 'F', gen: 0, english: "mother's brother's daughter" }),
  term({ pattern: 'M.Z.S', term: 'मावस भाऊ', oblique: 'मावस भावा', romanTerm: 'mavas bhau', romanOblique: 'mavas bhava', gender: 'M', gen: 0, english: "mother's sister's son" }),
  term({ pattern: 'M.Z.D', term: 'मावस बहीण', oblique: 'मावस बहिणी', romanTerm: 'mavas bahin', romanOblique: 'mavas bahini', gender: 'F', gen: 0, english: "mother's sister's daughter" }),

  // Children of paternal चुलत cousins
  term({ pattern: 'F.B.S.S', term: 'चुलत पुतणा', oblique: 'चुलत पुतण्या', romanTerm: 'chulat putana', romanOblique: 'chulat putanya', gender: 'M', gen: -1, english: "father's brother's son's son (paternal cousin's son)", alts: ALT_PUTANA }),
  term({ pattern: 'F.B.S.D', term: 'चुलत पुतणी', oblique: 'चुलत पुतणी', romanTerm: 'chulat putani', romanOblique: 'chulat putani', gender: 'F', gen: -1, english: "father's brother's son's daughter (paternal cousin's daughter)", alts: ALT_PUTANI }),
  term({ pattern: 'F.B.D.S', term: 'चुलत भाचा', oblique: 'चुलत भाच्या', romanTerm: 'chulat bhacha', romanOblique: 'chulat bhachya', gender: 'M', gen: -1, english: "father's brother's daughter's son (paternal cousin's son)" }),
  term({ pattern: 'F.B.D.D', term: 'चुलत भाची', oblique: 'चुलत भाची', romanTerm: 'chulat bhachi', romanOblique: 'chulat bhachi', gender: 'F', gen: -1, english: "father's brother's daughter's daughter (paternal cousin's daughter)" }),

  // Spouse
  term({ pattern: 'H', term: 'नवरा', oblique: 'नवऱ्या', romanTerm: 'navra', romanOblique: 'navrya', gender: 'M', gen: 0, english: 'husband', alts: ALT_PATI }),
  term({ pattern: 'W', term: 'बायको', oblique: 'बायको', romanTerm: 'bayko', romanOblique: 'bayko', gender: 'F', gen: 0, english: 'wife', alts: ALT_PATNI }),
  term({ pattern: 'H.W', term: 'सवत', oblique: 'सवते', romanTerm: 'savat', romanOblique: 'savate', gender: 'F', gen: 0, english: "husband's other wife (co-wife)" }),

  // Core in-laws
  term({ pattern: 'H.F', term: 'सासरा', oblique: 'सासऱ्यां', romanTerm: 'sasra', romanOblique: 'sasryan', gender: 'M', gen: 1, respectful: true, english: "husband's father (father-in-law)" }),
  term({ pattern: 'W.F', term: 'सासरा', oblique: 'सासऱ्यां', romanTerm: 'sasra', romanOblique: 'sasryan', gender: 'M', gen: 1, respectful: true, english: "wife's father (father-in-law)" }),
  term({ pattern: 'H.M', term: 'सासू', oblique: 'सासू', romanTerm: 'sasu', romanOblique: 'sasu', gender: 'F', gen: 1, respectful: true, english: "husband's mother (mother-in-law)" }),
  term({ pattern: 'W.M', term: 'सासू', oblique: 'सासू', romanTerm: 'sasu', romanOblique: 'sasu', gender: 'F', gen: 1, respectful: true, english: "wife's mother (mother-in-law)" }),
  term({ pattern: 'S.W', term: 'सून', oblique: 'सुने', romanTerm: 'sun', romanOblique: 'sune', gender: 'F', gen: -1, english: "son's wife (daughter-in-law)" }),
  term({ pattern: 'D.H', term: 'जावई', oblique: 'जावया', romanTerm: 'javai', romanOblique: 'javaya', gender: 'M', gen: -1, english: "daughter's husband (son-in-law)" }),
  term({ pattern: 'H.B', term: 'दीर', oblique: 'दिरा', romanTerm: 'dir', romanOblique: 'dira', gender: 'M', gen: 0, english: "husband's brother" }),
  term({ pattern: 'H.Z', term: 'नणंद', oblique: 'नणंदे', romanTerm: 'nanand', romanOblique: 'nanande', gender: 'F', gen: 0, english: "husband's sister" }),
  term({ pattern: 'W.B', term: 'मेव्हणा', oblique: 'मेव्हण्या', romanTerm: 'mevhana', romanOblique: 'mevhanya', gender: 'M', gen: 0, english: "wife's brother" }),
  term({ pattern: 'W.Z', term: 'मेव्हणी', oblique: 'मेव्हणी', romanTerm: 'mevhani', romanOblique: 'mevhani', gender: 'F', gen: 0, english: "wife's sister" }),
  term({ pattern: 'B.W', term: 'वहिनी', oblique: 'वहिनी', romanTerm: 'vahini', romanOblique: 'vahini', gender: 'F', gen: 0, english: "brother's wife (when ego is male; भावजय when ego is female)" }),
  term({ pattern: 'Z.H', term: 'मेव्हणा', oblique: 'मेव्हण्या', romanTerm: 'mevhana', romanOblique: 'mevhanya', gender: 'M', gen: 0, english: "sister's husband" }),
  term({ pattern: 'H.B.W', term: 'जाऊ', oblique: 'जाऊ', romanTerm: 'jau', romanOblique: 'jau', gender: 'F', gen: 0, english: "husband's brother's wife" }),
  term({ pattern: 'W.Z.H', term: 'साडू', oblique: 'साडू', romanTerm: 'sadu', romanOblique: 'sadu', gender: 'M', gen: 0, english: "wife's sister's husband" }),
  term({ pattern: 'H.F.B', term: 'चुलत सासरे', oblique: 'चुलत सासऱ्यां', romanTerm: 'chulat sasre', romanOblique: 'chulat sasryan', gender: 'M', gen: 1, respectful: true, english: "husband's father's brother (husband's paternal uncle)" }),
  term({ pattern: 'W.F.B', term: 'चुलत सासरे', oblique: 'चुलत सासऱ्यां', romanTerm: 'chulat sasre', romanOblique: 'chulat sasryan', gender: 'M', gen: 1, respectful: true, english: "wife's father's brother (wife's paternal uncle)" }),
  term({ pattern: 'H.F.B.W', term: 'चुलत सासू', oblique: 'चुलत सासू', romanTerm: 'chulat sasu', romanOblique: 'chulat sasu', gender: 'F', gen: 1, respectful: true, english: "husband's father's brother's wife" }),
  term({ pattern: 'W.F.B.W', term: 'चुलत सासू', oblique: 'चुलत सासू', romanTerm: 'chulat sasu', romanOblique: 'chulat sasu', gender: 'F', gen: 1, respectful: true, english: "wife's father's brother's wife" }),
  term({ pattern: 'H.F.B.S', term: 'चुलत दीर', oblique: 'चुलत दिरा', romanTerm: 'chulat dir', romanOblique: 'chulat dira', gender: 'M', gen: 0, english: "husband's father's brother's son (husband's paternal cousin)" }),
  term({ pattern: 'W.F.B.S', term: 'चुलत मेव्हणा', oblique: 'चुलत मेव्हण्या', romanTerm: 'chulat mevna', romanOblique: 'chulat mevnya', gender: 'M', gen: 0, english: "wife's father's brother's son (wife's paternal cousin)" }),
  term({ pattern: 'W.F.B.D', term: 'चुलत वहिनी', oblique: 'चुलत वहिनी', romanTerm: 'chulat vahini', romanOblique: 'chulat vahini', gender: 'F', gen: 0, english: "wife's father's brother's daughter (wife's paternal cousin)" }),
  term({ pattern: 'W.F.B.S.W', term: 'चुलत वहिनी', oblique: 'चुलत वहिनी', romanTerm: 'chulat vahini', romanOblique: 'chulat vahini', gender: 'F', gen: 0, english: "wife's father's brother's son's wife (wife's paternal cousin's wife)" }),
  term({ pattern: 'H.F.B.D', term: 'चुलत नणंद', oblique: 'चुलत नणंदे', romanTerm: 'chulat nanand', romanOblique: 'chulat nanande', gender: 'F', gen: 0, english: "husband's father's brother's daughter (husband's paternal cousin)" }),

  // Spouse’s आत्ये / मामे / मावस cousins (पत्नीचा / पतीचा). These are
  // possessive-chain terms, so Y takes च्या. Spelling is आत्ये, matching F.Z.S.
  term({ pattern: 'W.F.Z.S', term: 'पत्नीचा आत्ये भाऊ', oblique: 'पत्नीच्या आत्ये भावा', romanTerm: 'patnicha atye bhau', romanOblique: 'patnichya atye bhava', gender: 'M', gen: 0, possessiveChain: true, english: "wife's father's sister's son (wife's paternal aunt's son)" }),
  term({ pattern: 'W.F.Z.D', term: 'पत्नीची आत्ये बहीण', oblique: 'पत्नीच्या आत्ये बहिणी', romanTerm: 'patnichi atye bahin', romanOblique: 'patnichya atye bahini', gender: 'F', gen: 0, possessiveChain: true, english: "wife's father's sister's daughter (wife's paternal aunt's daughter)" }),
  term({ pattern: 'W.M.B.S', term: 'पत्नीचा मामे भाऊ', oblique: 'पत्नीच्या मामे भावा', romanTerm: 'patnicha mame bhau', romanOblique: 'patnichya mame bhava', gender: 'M', gen: 0, possessiveChain: true, english: "wife's mother's brother's son (wife's maternal uncle's son)" }),
  term({ pattern: 'W.M.B.D', term: 'पत्नीची मामे बहीण', oblique: 'पत्नीच्या मामे बहिणी', romanTerm: 'patnichi mame bahin', romanOblique: 'patnichya mame bahini', gender: 'F', gen: 0, possessiveChain: true, english: "wife's mother's brother's daughter (wife's maternal uncle's daughter)" }),
  term({ pattern: 'W.M.Z.S', term: 'पत्नीचा मावस भाऊ', oblique: 'पत्नीच्या मावस भावा', romanTerm: 'patnicha mavas bhau', romanOblique: 'patnichya mavas bhava', gender: 'M', gen: 0, possessiveChain: true, english: "wife's mother's sister's son (wife's maternal aunt's son)" }),
  term({ pattern: 'W.M.Z.D', term: 'पत्नीची मावस बहीण', oblique: 'पत्नीच्या मावस बहिणी', romanTerm: 'patnichi mavas bahin', romanOblique: 'patnichya mavas bahini', gender: 'F', gen: 0, possessiveChain: true, english: "wife's mother's sister's daughter (wife's maternal aunt's daughter)" }),
  term({ pattern: 'H.F.Z.S', term: 'पतीचा आत्ये भाऊ', oblique: 'पतीच्या आत्ये भावा', romanTerm: 'paticha atye bhau', romanOblique: 'patichya atye bhava', gender: 'M', gen: 0, possessiveChain: true, english: "husband's father's sister's son (husband's paternal aunt's son)" }),
  term({ pattern: 'H.F.Z.D', term: 'पतीची आत्ये बहीण', oblique: 'पतीच्या आत्ये बहिणी', romanTerm: 'patichi atye bahin', romanOblique: 'patichya atye bahini', gender: 'F', gen: 0, possessiveChain: true, english: "husband's father's sister's daughter (husband's paternal aunt's daughter)" }),
  term({ pattern: 'H.M.B.S', term: 'पतीचा मामे भाऊ', oblique: 'पतीच्या मामे भावा', romanTerm: 'paticha mame bhau', romanOblique: 'patichya mame bhava', gender: 'M', gen: 0, possessiveChain: true, english: "husband's mother's brother's son (husband's maternal uncle's son)" }),
  term({ pattern: 'H.M.B.D', term: 'पतीची मामे बहीण', oblique: 'पतीच्या मामे बहिणी', romanTerm: 'patichi mame bahin', romanOblique: 'patichya mame bahini', gender: 'F', gen: 0, possessiveChain: true, english: "husband's mother's brother's daughter (husband's maternal uncle's daughter)" }),
  term({ pattern: 'H.M.Z.S', term: 'पतीचा मावस भाऊ', oblique: 'पतीच्या मावस भावा', romanTerm: 'paticha mavas bhau', romanOblique: 'patichya mavas bhava', gender: 'M', gen: 0, possessiveChain: true, english: "husband's mother's sister's son (husband's maternal aunt's son)" }),
  term({ pattern: 'H.M.Z.D', term: 'पतीची मावस बहीण', oblique: 'पतीच्या मावस बहिणी', romanTerm: 'patichi mavas bahin', romanOblique: 'patichya mavas bahini', gender: 'F', gen: 0, possessiveChain: true, english: "husband's mother's sister's daughter (husband's maternal aunt's daughter)" }),
  term({ pattern: 'S.S.W', term: 'नातसून', oblique: 'नातसुने', romanTerm: 'natsun', romanOblique: 'natsune', gender: 'F', gen: -2, english: "son's son's wife" }),
  term({ pattern: 'D.S.W', term: 'नातसून', oblique: 'नातसुने', romanTerm: 'natsun', romanOblique: 'natsune', gender: 'F', gen: -2, english: "daughter's son's wife" }),
  term({ pattern: 'S.D.H', term: 'नातजावई', oblique: 'नातजावया', romanTerm: 'natjavai', romanOblique: 'natjavaya', gender: 'M', gen: -2, english: "son's daughter's husband" }),
  term({ pattern: 'D.D.H', term: 'नातजावई', oblique: 'नातजावया', romanTerm: 'natjavai', romanOblique: 'natjavaya', gender: 'M', gen: -2, english: "daughter's daughter's husband" }),
  term({ pattern: 'S.W.F', term: 'व्याही', oblique: 'व्याह्यां', romanTerm: 'vyahi', romanOblique: 'vyahyan', gender: 'M', gen: 1, respectful: true, english: "son's wife's father" }),
  term({ pattern: 'D.H.F', term: 'व्याही', oblique: 'व्याह्यां', romanTerm: 'vyahi', romanOblique: 'vyahyan', gender: 'M', gen: 1, respectful: true, english: "daughter's husband's father" }),
  term({ pattern: 'S.W.M', term: 'विहीण', oblique: 'विहिणी', romanTerm: 'vihin', romanOblique: 'vihini', gender: 'F', gen: 1, respectful: true, english: "son's wife's mother" }),
  term({ pattern: 'D.H.M', term: 'विहीण', oblique: 'विहिणी', romanTerm: 'vihin', romanOblique: 'vihini', gender: 'F', gen: 1, respectful: true, english: "daughter's husband's mother" }),

  // Step-parent via the biological parent's spouse
  term({ pattern: 'F.W', term: 'सावत्र आई', oblique: 'सावत्र आई', romanTerm: 'savatr aai', romanOblique: 'savatr aai', gender: 'F', gen: 1, respectful: true, english: "father's wife (stepmother, when not the biological mother)" }),
  term({ pattern: 'M.H', term: 'सावत्र वडील', oblique: 'सावत्र वडिलां', romanTerm: 'savatr vadil', romanOblique: 'savatr vadilan', gender: 'M', gen: 1, respectful: true, english: "mother's husband (stepfather, when not the biological father)" })
];

export const MARATHI_KIN_TERMS = MANUAL_TERMS.concat(generatedLinealTerms());

const TERM_BY_PATTERN = new Map(MARATHI_KIN_TERMS.map((row) => [row.pattern, row]));

export function lookupMarathiKinTerm(pattern) {
  if (!pattern) return null;
  return TERM_BY_PATTERN.get(pattern) || null;
}

const LETTER_ROWS = {
  F: { term: 'वडील', oblique: 'वडिलां', gender: 'M', respectful: true },
  M: { term: 'आई', oblique: 'आई', gender: 'F', respectful: true },
  B: { term: 'भाऊ', oblique: 'भावा', gender: 'M', respectful: false },
  Z: { term: 'बहीण', oblique: 'बहिणी', gender: 'F', respectful: false },
  S: { term: 'मुलगा', oblique: 'मुला', gender: 'M', respectful: false },
  D: { term: 'मुलगी', oblique: 'मुली', gender: 'F', respectful: false },
  H: { term: 'नवरा', oblique: 'नवऱ्या', gender: 'M', respectful: false },
  W: { term: 'बायको', oblique: 'बायको', gender: 'F', respectful: false },
  P: { term: 'पालक', oblique: 'पालकां', gender: 'U', respectful: false },
  C: { term: 'मूल', oblique: 'मुला', gender: 'U', respectful: false },
  E: { term: 'जोडीदार', oblique: 'जोडीदारा', gender: 'U', respectful: false }
};

const LETTER_GENDER = {
  F: 'M', B: 'M', S: 'M', H: 'M',
  M: 'F', Z: 'F', D: 'F', W: 'F',
  P: 'U', C: 'U', E: 'U'
};

function lastLetterGender(pattern) {
  const letters = String(pattern || '').split('.').filter(Boolean);
  const last = letters[letters.length - 1];
  return LETTER_GENDER[last] || 'U';
}

/**
 * Possessive particle that agrees with the FOLLOWING head noun.
 * - चा  masculine singular (भाऊ, मुलगा, नातू, …)
 * - ची  feminine (बहीण, मुलगी, आई, नात, …)
 * - चे  neuter, plural, or respectful masculine (वडील, आजोबा, नाना, काका, सासरा, …)
 * - च्या when the possessed noun is itself in the oblique because another
 *   possessive follows (वडिलांच्या भावाचा मुलगा, आईच्या बहिणीची मुलगी)
 * The possessor is always in the oblique (वडिलां, आई, भावा, बहिणी, मुला, मुली).
 */
export function possessiveParticle({ gender, respectful = false, followedByPossessive = false } = {}) {
  if (followedByPossessive) return 'च्या';
  const g = String(gender || 'U').toUpperCase().charAt(0);
  if (g === 'F') return 'ची';
  if (respectful && g === 'M') return 'चे';
  if (g === 'M') return 'चा';
  return 'चे';
}

function possessiveCha(gender, respectful) {
  return possessiveParticle({ gender, respectful, followedByPossessive: false });
}

function tokenInfo(patternOrLetter) {
  const row = lookupMarathiKinTerm(patternOrLetter);
  if (row) {
    return { term: row.term, oblique: row.oblique, gender: row.gender, respectful: !!row.respectful, pattern: row.pattern };
  }
  const letter = LETTER_ROWS[patternOrLetter];
  if (letter) return { ...letter, pattern: patternOrLetter };
  return { term: patternOrLetter, oblique: patternOrLetter, gender: 'U', respectful: false, pattern: patternOrLetter };
}

function maxPatternLen() {
  let maxLen = 1;
  for (const row of MARATHI_KIN_TERMS) {
    const n = row.pattern.split('.').length;
    if (n > maxLen) maxLen = n;
  }
  return maxLen;
}

function isParentLetter(letter) {
  return letter === 'F' || letter === 'M';
}

function isChildLetter(letter) {
  return letter === 'S' || letter === 'D' || letter === 'C';
}

function greedyPackLetters(letters) {
  const maxLen = maxPatternLen();
  const tokens = [];
  let i = 0;
  while (i < letters.length) {
    let found = null;
    const remain = letters.length - i;
    for (let len = Math.min(maxLen, remain); len >= 1; len -= 1) {
      const cand = letters.slice(i, i + len).join('.');
      if (lookupMarathiKinTerm(cand) || (len === 1 && LETTER_ROWS[cand])) {
        found = tokenInfo(cand);
        found.len = len;
        break;
      }
    }
    if (!found) {
      found = tokenInfo(letters[i]);
      found.len = 1;
    }
    tokens.push(found);
    i += found.len;
  }
  return tokens;
}

/**
 * Pack a run of child letters as मुलगा/मुलगी, or नातू/नात when a
 * grandchild pattern (or a longer mapped descendant) fits naturally.
 */
function packChildDescent(leftover) {
  if (!leftover.length) return [];
  const whole = leftover.join('.');
  if (lookupMarathiKinTerm(whole)) {
    const child = tokenInfo(whole);
    child.len = leftover.length;
    return [child];
  }
  const tokens = [];
  let i = 0;
  while (i < leftover.length) {
    let found = null;
    for (let len = leftover.length - i; len >= 1; len -= 1) {
      const cand = leftover.slice(i, i + len).join('.');
      if (lookupMarathiKinTerm(cand) || (len === 1 && LETTER_ROWS[cand])) {
        found = tokenInfo(cand);
        found.len = len;
        break;
      }
    }
    if (!found) {
      found = tokenInfo(leftover[i]);
      found.len = 1;
    }
    tokens.push(found);
    i += found.len;
  }
  return tokens;
}

/**
 * For unmapped cousin paths, start the chain from Y's ancestor one generation
 * closer than the top sibling: parent (वडिलांच्या/आईच्या) for 2nd cousins,
 * grandparent (आजोबांच्या/आजींच्या, नानांच्या/नानींच्या) for 3rd,
 * पणजोबांच्या/पणजींच्या for 4th, खापरपणजोबांच्या/खापरपणजींच्या for 5th.
 * Then that ancestor's mapped cousin/sibling term, then child nouns
 * (मुलगा/मुलगी, or नातू/नात when the leftover is a grandchild pattern).
 * The same peel applies to removed cousins.
 * E.g. F.F.Z.D.D → वडिलांच्या आत्ये बहिणीची मुलगी (not आत्या आजींची नात);
 *      F.F.F.Z.D.D.D → आजोबांच्या आत्ये बहिणीची नात.
 */
function packViaAncestorCousin(letters) {
  if (letters.length < 3) return null;
  let upCount = 0;
  while (upCount < letters.length && isParentLetter(letters[upCount])) upCount += 1;
  if (upCount < 2) return null;
  const peel = upCount - 1;
  const prefixPat = letters.slice(0, peel).join('.');
  const ancestorRow = lookupMarathiKinTerm(prefixPat);
  if (!ancestorRow || ancestorRow.gen < 1) return null;
  const rest = letters.slice(peel);
  let best = null;
  for (let len = rest.length; len >= 1; len -= 1) {
    const cand = rest.slice(0, len).join('.');
    const row = lookupMarathiKinTerm(cand);
    if (!row || row.gen !== 0) continue;
    const leftover = rest.slice(len);
    if (!leftover.every(isChildLetter)) continue;
    best = { len, leftover };
    break;
  }
  if (!best) return null;
  const ancestor = tokenInfo(prefixPat);
  ancestor.len = peel;
  const cousin = tokenInfo(rest.slice(0, best.len).join('.'));
  cousin.len = best.len;
  return [ancestor, cousin, ...packChildDescent(best.leftover)];
}

/**
 * Prefer a mapped term plus child nouns when that term is closer than a
 * grandparent (gen < 2). This lets 2nd cousins through a mapped parent’s
 * cousin pack as चुलत आत्याची मुलगी / चुलत काकांचा मुलगा, without
 * turning F.F.Z.D.D into आत्या आजींची नात (gen 2 heads are left to the peel).
 */
function packViaMappedTermPlusChildren(letters) {
  if (letters.length < 2) return null;
  for (let len = letters.length - 1; len >= 1; len -= 1) {
    const prefix = letters.slice(0, len).join('.');
    const row = lookupMarathiKinTerm(prefix);
    if (!row || row.gen >= 2) continue;
    const leftover = letters.slice(len);
    if (!leftover.length || !leftover.every(isChildLetter)) continue;
    const head = tokenInfo(prefix);
    head.len = len;
    return [head, ...packChildDescent(leftover)];
  }
  return null;
}

/**
 * Pack a kinship pattern into known terms, then a grammatical possessive chain.
 * 2nd cousins through a mapped parent’s cousin (चुलत काका / आत्या / मामा /
 * मावशी) use that term plus a child noun. Other unmapped 2nd cousins use
 * parent + parent's cousin + child (वडिलांच्या आत्ये बहिणीची मुलगी); more
 * distant cousins start from grandfather / पणजोबा / खापरपणजोबा as
 * appropriate, not a grandparent-grandchild shortcut such as आत्या आजींची नात.
 */
export function packKnownKinTerms(pattern) {
  const letters = String(pattern || '').split('.').filter(Boolean);
  if (!letters.length) return [];
  const whole = letters.join('.');
  if (lookupMarathiKinTerm(whole)) return [tokenInfo(whole)];
  const viaMapped = packViaMappedTermPlusChildren(letters);
  if (viaMapped) return viaMapped;
  const viaAncestor = packViaAncestorCousin(letters);
  if (viaAncestor) return viaAncestor;
  return greedyPackLetters(letters);
}

function joinPossessiveChain(tokens) {
  if (!tokens.length) return '';
  if (tokens.length === 1) return tokens[0].term;
  const last = tokens[tokens.length - 1];
  const parts = [];
  for (let i = 0; i < tokens.length - 1; i += 1) {
    const tok = tokens[i];
    const followedByPossessive = i < tokens.length - 2;
    const particle = possessiveParticle({
      gender: last.gender,
      respectful: last.respectful,
      followedByPossessive
    });
    parts.push(`${tok.oblique}${particle}`);
  }
  parts.push(last.term);
  return parts.join(' ');
}

/** Letter-by-letter chain (no table packing), for grammar and last-resort fallback. */
export function letterMarathiChain(pattern) {
  const letters = String(pattern || '').split('.').filter(Boolean);
  return joinPossessiveChain(letters.map((letter) => tokenInfo(letter)));
}

export function descriptiveMarathiChain(pattern) {
  const packed = joinPossessiveChain(packKnownKinTerms(pattern));
  if (packed) return packed;
  return letterMarathiChain(pattern);
}

export function isComparableBirthParts(parts) {
  if (!parts || parts.year == null || parts.year === '') return false;
  const year = Number(parts.year);
  if (!Number.isFinite(year)) return false;
  const q = parts.qualifier;
  if (q) return false;
  return true;
}

/**
 * Compare two parsed birth-date objects (from parseFlexibleDateParts).
 * Returns -1 if a is earlier, 1 if a is later, 0 if equal, or null if
 * either date is missing, qualified (ABT/BEF/AFT/BET/…), or too coarse
 * to order reliably (e.g. same year but month unknown).
 */
export function compareReliableBirthParts(a, b) {
  if (!isComparableBirthParts(a) || !isComparableBirthParts(b)) return null;
  const ay = Number(a.year);
  const by = Number(b.year);
  if (ay !== by) return ay < by ? -1 : 1;
  if (a.month == null || b.month == null) return null;
  if (a.month !== b.month) return a.month < b.month ? -1 : 1;
  if (a.day == null || b.day == null) return null;
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  return 0;
}

/**
 * @param {*} egoParts birth of the reference person (Y)
 * @param {*} alterParts birth of the person being described (X)
 * @returns {'older'|'younger'|null} age of X relative to Y, or null to omit the prefix
 */
export function ageRelationFromBirthParts(egoParts, alterParts) {
  const cmp = compareReliableBirthParts(egoParts, alterParts);
  if (cmp == null || cmp === 0) return null;
  return cmp > 0 ? 'older' : 'younger';
}

function agePrefix(gender, ageRelation, forOblique) {
  if (ageRelation === 'older') {
    if (forOblique) return 'मोठ्या ';
    return String(gender).toUpperCase() === 'F' ? 'मोठी ' : 'मोठा ';
  }
  if (ageRelation === 'younger') return 'लहान ';
  return '';
}

function appliesSiblingAgePrefix(pattern) {
  return pattern === 'B' || pattern === 'Z';
}

function pronounHa(sex) {
  const s = String(sex || 'U').toUpperCase().charAt(0);
  if (s === 'M') return 'हा';
  if (s === 'F') return 'ही';
  return 'हे';
}

function possessiveTumcha(gender, respectful, followedByPossessive) {
  if (followedByPossessive) return 'तुमच्या';
  const g = String(gender || 'U').toUpperCase().charAt(0);
  if (g === 'F') return 'तुमची';
  if (respectful && g === 'M') return 'तुमचे';
  if (g === 'M') return 'तुमचा';
  return 'तुमचे';
}

function alreadyHasSavatr(termText) {
  return String(termText || '').startsWith('सावत्र ');
}

const BHAVJAY = { term: 'भावजय', oblique: 'भावजये', romanTerm: 'bhavjay', romanOblique: 'bhavjaye', gender: 'F', respectful: false };

/**
 * Resolve the displayed Marathi term for a kinship pattern, with optional
 * elder/younger (siblings only) and half/step/adoptive prefixes.
 * Brother's wife is वहिनी, or भावजय when the reference person (ego / from) is female.
 */
export function resolveMarathiKin(opts = {}) {
  const getSex = opts.getSex;
  let pattern = opts.pattern;
  if (!pattern && Array.isArray(opts.path) && opts.path.length >= 2) {
    pattern = encodeKinshipPattern(opts.path, getSex);
  }
  pattern = pattern || '';

  const row = lookupMarathiKinTerm(pattern);
  const egoFemale = String(opts.fromSex || '').toUpperCase().charAt(0) === 'F';
  const useBhavjay = pattern === 'B.W' && egoFemale;

  let gender = useBhavjay ? 'F' : (row ? row.gender : lastLetterGender(pattern));
  let respectful = useBhavjay ? false : !!(row && row.respectful);
  let mapped = !!row;
  let source = row ? 'table' : 'fallback';

  let chainTokens = 0;
  let baseTerm = useBhavjay ? BHAVJAY.term : (row ? row.term : '');
  let baseOblique = useBhavjay ? BHAVJAY.oblique : (row ? row.oblique : '');
  let romanTerm = useBhavjay ? BHAVJAY.romanTerm : (row ? row.romanTerm : '');
  let romanOblique = useBhavjay ? BHAVJAY.romanOblique : (row ? row.romanOblique : '');

  if (!baseTerm) {
    const tokens = packKnownKinTerms(pattern);
    chainTokens = tokens.length;
    baseTerm = joinPossessiveChain(tokens);
    if (tokens.length) {
      const last = tokens[tokens.length - 1];
      gender = last.gender || lastLetterGender(pattern);
      respectful = !!last.respectful;
      const lastObl = last.oblique || last.term;
      if (tokens.length === 1) baseOblique = lastObl;
      else {
        const head = tokens.slice(0, -1).map((tok, i, arr) => {
          const particle = i < arr.length - 1 ? 'च्या' : possessiveCha(last.gender, last.respectful);
          return `${tok.oblique}${particle}`;
        });
        baseOblique = `${head.join(' ')} ${lastObl}`.trim();
      }
    }
    source = baseTerm ? 'descriptive' : 'english';
    if (!baseTerm) {
      baseTerm = String(opts.englishTitle || '').trim();
      baseOblique = baseTerm;
      respectful = false;
    }
    if (!baseTerm) {
      baseTerm = 'नातेवाईक';
      baseOblique = 'नातेवाईका';
    }
    mapped = false;
  }

  const useAge = appliesSiblingAgePrefix(pattern) && (opts.ageRelation === 'older' || opts.ageRelation === 'younger');
  const preNom = useAge ? agePrefix(gender, opts.ageRelation, false) : '';
  const preObl = useAge ? agePrefix(gender, opts.ageRelation, true) : '';

  let qualifier = '';
  if (opts.half) qualifier = 'सावत्र ';
  else if (opts.step && !alreadyHasSavatr(baseTerm)) qualifier = 'सावत्र ';
  else if (opts.adoptive) qualifier = 'दत्तक ';

  const termText = qualifier + preNom + baseTerm;
  const oblique = qualifier + preObl + baseOblique;
  const roman = (qualifier ? (opts.half || opts.step ? 'savatr ' : 'dattak ') : '') + (useAge ? (opts.ageRelation === 'older' ? (gender === 'F' ? 'mothi ' : 'motha ') : 'lahan ') : '') + (romanTerm || '');

  const isPossessiveChain = !!(row && row.possessiveChain) || (!mapped && chainTokens > 1);
  return {
    pattern,
    term: termText,
    oblique,
    romanTerm: roman.trim(),
    romanOblique: (qualifier ? (opts.half || opts.step ? 'savatr ' : 'dattak ') : '') + preObl.replace('मोठ्या ', 'mothya ').replace('लहान ', 'lahan ') + (romanOblique || ''),
    gender,
    gen: row ? row.gen : null,
    respectful,
    mapped,
    source,
    isPossessiveChain,
    tokenCount: mapped || useBhavjay ? 1 : chainTokens,
    row: row || null
  };
}

export function formatMarathiKinshipSentence(opts = {}) {
  if (isSelfKinship(opts)) return formatMarathiSelfLabel(selfSexFromOpts(opts));
  const resolved = resolveMarathiKin(opts);
  const ha = pronounHa(opts.toSex);
  const cha = possessiveParticle({
    gender: resolved.gender,
    respectful: resolved.respectful,
    followedByPossessive: !!resolved.isPossessiveChain
  });
  const toName = String(opts.toName || '').trim() || 'ही व्यक्ती';
  const fromName = String(opts.fromName || '').trim() || 'त्यांचे';
  return `${toName} ${ha} ${fromName} ${cha} ${resolved.term} आहे`;
}

export function formatMarathiKinshipLabel(opts = {}) {
  if (isSelfKinship(opts)) return formatMarathiSelfLabel(selfSexFromOpts(opts));
  const resolved = resolveMarathiKin(opts);
  const cha = possessiveTumcha(resolved.gender, resolved.respectful, !!resolved.isPossessiveChain);
  return `${cha} ${resolved.term}`;
}

function formatAlts(row) {
  if (!row.alts || !row.alts.length) return '';
  return row.alts.map((a) => {
    const obl = a.oblique && a.oblique !== a.term ? `, oblique ${a.oblique}` : '';
    return `${a.term}${obl}`;
  }).join('; ');
}

export function renderMarathiKinTableMarkdown() {
  const lines = [];
  lines.push('# Marathi kinship term table (phase 1, revised)');
  lines.push('');
  lines.push('Updated from your review (t172u–t174u). Your wording is the primary term. Alternates you gave are listed in the Alternates column (not used in the UI).');
  lines.push('');
  lines.push('Elder/younger prefixes (`मोठा` / `मोठी` / `लहान`, oblique `मोठ्या`) are **not** stored in this table. They are applied only to siblings (`B`, `Z`) when both birth dates can be compared reliably. If either date is missing, qualified (circa / before / after / between), or too approximate (for example the same year with no month), the prefix is omitted.');
  lines.push('');
  lines.push('Half- and step-relations take a `सावत्र` prefix (and adoptive a `दत्तक` prefix) on the base term, including relations through a `सवत` (husband’s other wife). `पती` / `पत्नी` are recorded as alternates; the UI uses `नवरा` / `बायको`. Brother’s wife is `वहिनी`, or `भावजय` when the reference person is female.');
  lines.push('');
  lines.push('Unmapped distant cousins are described from Y’s ancestor one generation closer than the top sibling, then that ancestor’s mapped cousin or sibling term, then child nouns (`मुलगा` / `मुलगी`, or `नातू` / `नात` when a grandchild leftover is natural). 2nd cousins through a mapped parent’s cousin pack as that term plus a child noun (`चुलत आत्याची मुलगी`, `चुलत काकांचा मुलगा`, with काका/मामा in the respectful oblique `काकां`/`मामां`). Other 2nd cousins still start from the parent (`वडिलांच्या आत्ये बहिणीची मुलगी`); 3rd cousins from the grandparent (`आजोबांच्या आत्ये बहिणीची नात`, or `आजींच्या` / `नानांच्या` / `नानींच्या` on the matching line); 4th from `पणजोबांच्या` / `पणजींच्या`; 5th from `खापरपणजोबांच्या` / `खापरपणजींच्या`. Removed cousins use the same peel. Do not describe these as a more distant ancestor’s grandchild (`आत्या आजींची नात`). Possessives follow Marathi agreement: `चा` / `ची` / `चे` agree with the following head noun (`चा` masculine singular, `ची` feminine, `चे` neuter, plural, or respectful masculine such as वडील / आजोबा); when the possessed noun is itself oblique because another possessive follows, the particle is `च्या` (वडिलांच्या भावाचा मुलगा, आईच्या बहिणीची मुलगी, आजोबांच्या आत्ये बहिणीची नात). The possessor is always oblique (वडिलां, आई, आजोबां, भावा, बहिणी, मुला, मुली, नातवा, नाती). In the sentence, Y’s name stands immediately before the particle (`X हा/ही Y चा/ची/चे {term} आहे`); if the term itself is a possessive chain, Y takes `च्या` (`Ellis Harbor ही Drew Harbor च्या वडिलांच्या आत्ये बहिणीची मुलगी आहे`, `Faye Harbor ही Drew Harbor च्या आजोबांच्या आत्ये बहिणीची नात आहे`).');
  lines.push('');
  lines.push('Parent’s cousins are mapped terms: `F.F.B.S` `चुलत काका`, `F.F.B.D` `चुलत आत्या`, `M.F.B.S` `चुलत मामा`, `M.F.B.D` `चुलत मावशी`, with spouses `चुलत काकू`, `चुलत मामी`, `काका (मावसा)` and `चुलत काका (चुलत मावसा)` (मावसा is shown in brackets in the displayed term), and `चुलत आत्तेमामा` (alts `मामा` / `आतोबा`, same scheme as `आत्तेमामा`). A paternal चुलत cousin’s child is `चुलत पुतणा` / `चुलत पुतणी` / `चुलत भाचा` / `चुलत भाची`. Spouse’s father’s brother is `चुलत सासरे` (`H.F.B`, `W.F.B`) and his wife `चुलत सासू`; husband’s paternal cousin is `चुलत दीर` / `चुलत नणंद`, and wife’s paternal cousins are `चुलत मेव्हणा` (`W.F.B.S`) and `चुलत वहिनी` (`W.F.B.D`); the मेव्हणा’s wife is also `चुलत वहिनी` (`W.F.B.S.W`). Spouse’s father’s sister’s children and mother’s siblings’ children are mapped as `पत्नीचा आत्ये भाऊ` / `पत्नीची आत्ये बहीण`, `पत्नीचा मामे भाऊ` / `पत्नीची मामे बहीण`, `पत्नीचा मावस भाऊ` / `पत्नीची मावस बहीण`, and the matching `पतीचा` / `पतीची` forms (`W.F.Z.S`, `W.M.B.S`, `W.M.Z.S`, `H.F.Z.S`, and the sister/daughter patterns). Spelling is `आत्ये`, matching `F.Z.S` `आत्ये भाऊ` (not `आते`). These terms are possessive chains, so Y takes `च्या` (`Oscar Lane हा Sam Brook च्या पत्नीचा आत्ये भाऊ आहे`). Their children pack through the mapped term (`W.F.Z.S.S` `पत्नीच्या आत्ये भावाचा मुलगा`), not the older सासरा/सासू peel (`सासऱ्यांचा भाचा`, or the incorrect `सासूचा पुतणा` for a मामे भाऊ). 2nd cousins through those parent’s-cousin terms pack as the term plus a child noun (`F.F.B.S.S` `चुलत काकांचा मुलगा`, `F.F.B.D.D` `चुलत आत्याची मुलगी`), not the older parent-peel (`वडिलांच्या चुलत भावाचा मुलगा`). आत्ये / मावस / मामे 2nd cousins and deeper lines still use the peel, and are not described as a grandparent’s grandchild (`आत्या आजींची नात`).');
  lines.push('');
  lines.push('`खापरपणजोबा` / `खापरपणजी` are written as one word (you also wrote `खापरपंजोबा` and `खापर पणजी`). They are used for every great-great-grandparent line, not only `आजोबांचे आजोबा` (`F.F.F.F`).');
  lines.push('');
  lines.push('| Pattern | English meaning | Term | Oblique | Roman term | Roman oblique | Gender | Gen | Respectful | Alternates | Flagged / notes |');
  lines.push('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const row of MARATHI_KIN_TERMS) {
    lines.push(`| \`${row.pattern}\` | ${row.english || ''} | ${row.term} | ${row.oblique} | ${row.romanTerm} | ${row.romanOblique} | ${row.gender} | ${row.gen} | ${row.respectful ? 'yes' : ''} | ${formatAlts(row)} | ${row.flag || ''} |`);
  }
  lines.push('');
  lines.push('## Counts');
  lines.push('');
  lines.push(`- Table rows: ${MARATHI_KIN_TERMS.length}`);
  const flagged = MARATHI_KIN_TERMS.filter((r) => r.flag);
  lines.push(`- Flagged (genuinely open): ${flagged.length}`);
  lines.push('');
  lines.push('## Open items (not assigned a primary term, or still a choice)');
  lines.push('');
  lines.push('None. `जाऊ` is the term for every husband’s brother’s wife (`H.B.W`, unflagged). Maternal grandfather’s brother is `चुलत नाना` (`M.F.B`, oblique `चुलत नानां`, respectful `चे`) and his wife is `चुलत नानी` (`M.F.B.W`).');
  lines.push('');
  return lines.join('\n');
}

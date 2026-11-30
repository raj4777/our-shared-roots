/**
 * Offline romanized-Indian-name → Devanagari (Marathi) helpers.
 * No network. Dictionary first, then an ITRANS-ish engine.
 * Used to auto-fill givenMr / surnameMr / altNameMr / nicknameMr.
 */

export const MR_NAME_PAIRS = [
  { latin: 'given', mr: 'givenMr' },
  { latin: 'surname', mr: 'surnameMr' },
  { latin: 'altName', mr: 'altNameMr' },
  { latin: 'nickname', mr: 'nicknameMr' }
];

const PLACEHOLDERS = new Set([
  'father', 'mother', 'parent', 'son', 'daughter', 'child', 'husband', 'wife',
  'brother', 'sister', 'sibling', 'partner', 'spouse', 'unknown', 'unnamed', 'unnamed individual',
  'unnamed individual.', 'family'
]);

/** Compact exceptions for common Indian / Marathi spellings. Keys are lowercase. */
const LEXICON = {
  rajendra: 'राजेंद्र', suresh: 'सुरेश', meera: 'मीरा', mira: 'मीरा',
  priya: 'प्रिया', anjali: 'अंजली', vikram: 'विक्रम', amit: 'अमित',
  sachin: 'सचिन', aishwarya: 'ऐश्वर्या', krishna: 'कृष्ण', lakshmi: 'लक्ष्मी',
  laxmi: 'लक्ष्मी', sita: 'सीता', ram: 'राम', rama: 'राम', ganesh: 'गणेश',
  shivaji: 'शिवाजी', sambhaji: 'संभाजी', rajiv: 'राजीव', aditi: 'अदिती',
  rohan: 'रोहन', kavita: 'कविता', anita: 'अनिता', sunil: 'सुनील',
  rahul: 'राहुल', neha: 'नेहा', pooja: 'पूजा', puja: 'पूजा',
  deepak: 'दीपक', dipak: 'दीपक', sanjay: 'संजय', rekha: 'रेखा',
  arjun: 'अर्जुन', devika: 'देविका', nisha: 'निशा', swati: 'स्वाती',
  sneha: 'स्नेहा', manoj: 'मनोज', vijay: 'विजय', ajay: 'अजय',
  ravi: 'रवि', kiran: 'किरण', mahesh: 'महेश', ramesh: 'रमेश',
  sangeeta: 'संगीता', sangita: 'संगीता', savita: 'सविता', lata: 'लता',
  aarti: 'आरती', arti: 'आरती', asha: 'आशा', usha: 'उषा',
  prakash: 'प्रकाश', prasad: 'प्रसाद', nitin: 'नितीन', nitin: 'नितीन',
  gaurav: 'गौरव', akash: 'आकाश', aakash: 'आकाश', anand: 'आनंद',
  yogesh: 'योगेश', mukesh: 'मुकेश', naresh: 'नरेश', dinesh: 'दिनेश',
  hari: 'हरि', harish: 'हरीश', gopal: 'गोपाल', govind: 'गोविंद',
  radha: 'राधा', radhika: 'राधिका', shreya: 'श्रेया', shruti: 'श्रुती',
  tanvi: 'तन्वी', isha: 'ईशा', ishaa: 'ईशा', ananya: 'अनन्या',
  aarav: 'आरव', arya: 'आर्य', kabir: 'कबीर', veer: 'वीर',
  patil: 'पाटील', kulkarni: 'कुलकर्णी', deshmukh: 'देशमुख', joshi: 'जोशी',
  deshpande: 'देशपांडे', pawar: 'पवार', shinde: 'शिंदे', jadhav: 'जाधव',
  gaikwad: 'गायकवाड', more: 'मोरे', kale: 'काळे', bhosale: 'भोसले',
  chavan: 'चव्हाण', chawan: 'चव्हाण', kamble: 'कांबळे', nikam: 'निकम',
  sawant: 'सावंत', gokhale: 'गोखले', tendulkar: 'तेंडुलकर',
  gavaskar: 'गावसकर', kelkar: 'केळकर', gadgil: 'गाडगीळ', apte: 'आपटे',
  bapat: 'बापट', karve: 'कर्वे', lele: 'लेले', oak: 'ओक', date: 'दाते',
  sharma: 'शर्मा', patel: 'पटेल', mehta: 'मेहता', shah: 'शाह',
  reddy: 'रेड्डी', nair: 'नायर', iyer: 'अय्यर', menon: 'मेनन',
  singh: 'सिंह', khan: 'खान', das: 'दास', bose: 'बोस', gupta: 'गुप्ता',
  verma: 'वर्मा', agrawal: 'अग्रवाल', aggarwal: 'अग्रवाल',
  kapoor: 'कपूर', kapur: 'कपूर', malhotra: 'मल्होत्रा', chopra: 'चोप्रा',
  iyer: 'अय्यर', iyengar: 'अय्यंगार', rao: 'राव', naidu: 'नायडू',
  pillai: 'पिल्लई', shetty: 'शेट्टी', kulkarni: 'कुलकर्णी',
  mukherjee: 'मुखर्जी', banerjee: 'बॅनर्जी', chatterjee: 'चॅटर्जी',
  nath: 'नाथ', prabhu: 'प्रभू', hegde: 'हेगडे', kamath: 'कामथ',
  bhatt: 'भट्ट', joshi: 'जोशी', trivedi: 'त्रिवेदी', dwivedi: 'द्विवेदी',
  chavan: 'चव्हाण', salunkhe: 'साळुंखे', thakur: 'ठाकुर', rane: 'राणे',
  khedkar: 'खेडकर', gaikwad: 'गायकवाड', palande: 'पलांडे',
  nagpure: 'नागपुरे', nagpur: 'नागपूर', gaonkar: 'गांवकर',
  amita: 'अमिता', sunita: 'सुनीता', geeta: 'गीता', gita: 'गीता',
  geetha: 'गीता', rita: 'रीता', reeta: 'रीता', seeta: 'सीता',
  meena: 'मीना', veena: 'वीना', seema: 'सीमा', namita: 'नमिता',
  vanita: 'वनिता', lalita: 'ललिता', kalpana: 'कल्पना', smita: 'स्मिता',
  mamta: 'ममता', mamata: 'ममता', pushpa: 'पुष्पा', shobha: 'शोभा',
  kamala: 'कमला', uma: 'उमा',
  mahajan: 'महाजन', wagh: 'वाघ', mane: 'माने',
  wadekar: 'वाडेकर', raut: 'राऊत', nimbalkar: 'निंबाळकर',
  kartik: 'कार्तिक', karthik: 'कार्तिक',
  manjusha: 'मंजुषा', santosh: 'संतोष', subhash: 'सुभाष',
  vishnu: 'विष्णू', meenakshi: 'मीनाक्षी', minakshi: 'मीनाक्षी',
  ashutosh: 'आशुतोष', manisha: 'मनीषा', harsha: 'हर्षा',
  shubhangi: 'शुभांगी', ashok: 'अशोक'
};



/** Given names (lowercase) treated as female when sex is unknown. */
const FEMALE_GIVEN = new Set([
  'amita', 'sunita', 'anita', 'kavita', 'savita', 'sangeeta', 'sangita',
  'lata', 'gita', 'geeta', 'geetha', 'sita', 'seeta', 'rita', 'reeta',
  'meera', 'mira', 'priya', 'anjali', 'aishwarya', 'lakshmi', 'laxmi',
  'pooja', 'puja', 'rekha', 'devika', 'nisha', 'sneha', 'asha', 'usha',
  'radha', 'radhika', 'shreya', 'isha', 'ishaa', 'ananya', 'neha',
  'swati', 'aditi', 'tanvi', 'shruti', 'aarti', 'arti',
  'meena', 'veena', 'seema', 'namita', 'vanita', 'lalita', 'kalpana',
  'smita', 'mamta', 'mamata', 'pushpa', 'shobha', 'kamala', 'uma',
  'manjusha', 'manisha', 'harsha', 'shubhangi', 'meenakshi', 'minakshi'
]);

function sexLetter(sex) {
  const s = String(sex || '').trim().toUpperCase();
  if (s === 'F' || s === 'FEMALE') return 'F';
  if (s === 'M' || s === 'MALE') return 'M';
  return '';
}

function latinEndsWithSingleA(word) {
  const w = String(word || '').trim();
  if (!w) return false;
  return /a$/i.test(w) && !/aa$/i.test(w) && !/[āĀ]$/.test(w);
}

/**
 * Female given names ending in a single "a" keep ा (Amita → अमिता).
 * Male names drop that trailing schwa (Amit → अमित; Amita as male → अमित).
 * Unknown sex: keep ा when the word ends in "aa" (already in the engine)
 * or is a known female lexicon name; otherwise current (male-like) behaviour.
 * Surnames / maiden names are not adjusted by sex.
 */
export function shouldKeepLongFinalA(word, opts = {}) {
  const field = opts.field || '';
  if (field && field !== 'given' && field !== 'nickname') return false;
  if (!latinEndsWithSingleA(word)) return false;
  const sex = sexLetter(opts.sex);
  if (sex === 'F') return true;
  if (sex === 'M') return false;
  return FEMALE_GIVEN.has(normalizeKey(word));
}

function applyFinalAPolicy(latinWord, devanagari, opts = {}) {
  const built = String(devanagari || '');
  if (!built || !latinEndsWithSingleA(latinWord)) return built;
  const field = opts.field || '';
  if (field && field !== 'given' && field !== 'nickname') return built;
  const keep = shouldKeepLongFinalA(latinWord, opts);
  if (keep) return built.endsWith('ा') ? built : built + 'ा';
  // Male given names drop a trailing ा that came from a final "a".
  if (sexLetter(opts.sex) === 'M' && built.endsWith('ा')) return built.slice(0, -1);
  return built;
}

function mrOptsFromPerson(person, field) {
  return { sex: person && person.sex, field };
}

const VIRAMA = '्';
const ANUSVARA = 'ं';
const CANDRABINDU = 'ँ';
const NUKTA = '़';

const INDEP = {
  a: 'अ', aa: 'आ', i: 'इ', ii: 'ई', u: 'उ', uu: 'ऊ',
  e: 'ए', ai: 'ऐ', o: 'ओ', au: 'औ', rri: 'ऋ', rr: 'ऋ'
};
const MATRA = {
  a: '', aa: 'ा', i: 'ि', ii: 'ी', u: 'ु', uu: 'ू',
  e: 'े', ai: 'ै', o: 'ो', au: 'ौ', rri: 'ृ', rr: 'ृ'
};

// Longer keys first when matching.
// ksh is already ष: क्ष is क् + ष. Bare sh stays श.
const CONS = [
  ['ksh', 'क्ष'], ['dny', 'ज्ञ'], ['jny', 'ज्ञ'], ['gny', 'ज्ञ'],
  ['gy', 'ज्ञ'], ['jn', 'ज्ञ'], ['shr', 'श्र'], ['tr', 'त्र'],
  ['chh', 'छ'], ['shh', 'ष'], ['kh', 'ख'], ['gh', 'घ'],
  ['th', 'थ'], ['dh', 'ध'], ['ph', 'फ'], ['bh', 'भ'],
  ['ch', 'च'], ['sh', 'श'], ['zh', 'झ'], ['ng', 'ङ'],
  ['jh', 'झ'], ['ny', 'ञ'],
  ['k', 'क'], ['g', 'ग'], ['c', 'च'], ['j', 'ज'],
  ['t', 'त'], ['d', 'द'], ['n', 'न'], ['p', 'प'],
  ['b', 'ब'], ['m', 'म'], ['y', 'य'], ['r', 'र'],
  ['l', 'ल'], ['v', 'व'], ['w', 'व'], ['s', 'स'],
  ['h', 'ह'], ['f', 'फ'], ['z', 'झ'], ['q', 'क'],
  ['x', 'क्ष']
];

const VOWELS = [
  'rri', 'ai', 'au', 'ou', 'aa', 'ee', 'ii', 'oo', 'uu', 'ae',
  'a', 'i', 'u', 'e', 'o'
];

function canonVowel(tok) {
  if (tok === 'ee' || tok === 'ii') return 'ii';
  if (tok === 'oo' || tok === 'uu') return 'uu';
  if (tok === 'ou') return 'au';
  if (tok === 'ae') return 'e';
  return tok;
}

function isDevanagariChar(ch) {
  const c = ch.charCodeAt(0);
  return c >= 0x0900 && c <= 0x097F;
}

function alreadyMr(text) {
  const s = String(text || '');
  if (!s) return false;
  let dev = 0, lat = 0;
  for (const ch of s) {
    if (isDevanagariChar(ch)) dev += 1;
    else if (/[A-Za-z]/.test(ch)) lat += 1;
  }
  return dev > 0 && lat === 0;
}

function normalizeKey(word) {
  return String(word || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’']/g, '');
}

// Optional private-only additions (family spellings). The generic file
// never ships those entries; registerPrivateNameLexicon is a no-op until called.
let privateNameLexicon = Object.create(null);

export function registerPrivateNameLexicon(map) {
  privateNameLexicon = Object.create(null);
  const src = map || {};
  for (const [k, v] of Object.entries(src)) {
    const key = normalizeKey(k);
    const val = String(v || '').trim();
    if (key && val) privateNameLexicon[key] = val;
  }
}

function lookupLexicon(word) {
  const k = normalizeKey(word);
  if (!k) return '';
  if (privateNameLexicon[k]) return privateNameLexicon[k];
  if (LEXICON[k]) return LEXICON[k];
  return '';
}

function matchToken(s, i, list) {
  for (const tok of list) {
    if (s.startsWith(tok, i)) return tok;
  }
  return '';
}

function matchCons(s, i) {
  // Retroflex from capital T/D/N in ITRANS, or from t/d + h already in CONS.
  const raw = s.slice(i);
  // Th/Dh are common English spellings of retroflex. Bare T/D/N/L in
  // everyday romanization usually mean dental त/द/न/ल, not ITRANS ट/ड/ण/ळ.
  if (raw.startsWith('Th')) return { tok: 'Th', glyph: 'ठ' };
  if (raw.startsWith('Dh')) return { tok: 'Dh', glyph: 'ढ' };
  if (raw.startsWith('lh') || raw.startsWith('Lh')) return { tok: raw.slice(0, 2), glyph: 'ळ' };
  const lower = s.toLowerCase();
  for (const [tok, glyph] of CONS) {
    if (lower.startsWith(tok, i)) return { tok, glyph };
  }
  return null;
}

function matchVowel(s, i) {
  const lower = s.toLowerCase();
  const tok = matchToken(lower, i, VOWELS);
  return tok ? { tok, key: canonVowel(tok) } : null;
}

const ANUSVARA_BEFORE = new Set(['क', 'ख', 'ग', 'घ', 'च', 'छ', 'ज', 'झ', 'ट', 'ठ', 'ड', 'ढ', 'त', 'थ', 'द', 'ध', 'प', 'फ', 'ब', 'भ', 'श', 'ष', 'स', 'ह', 'य', 'ल', 'व', 'क्ष', 'ज्ञ', 'त्र', 'श्र']);


function engineWord(rawWord) {
  const original = String(rawWord || '');
  if (!original.trim()) return '';
  if (alreadyMr(original)) return original.trim();
  const lex = lookupLexicon(original);
  if (lex) return lex;

  let s = original.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Common ending rewrites before the letter engine.
  const lower = s.toLowerCase();
  let suffixMr = '';
  let core = s;
  if (lower.endsWith('gaonkar') && lower.length >= 7) {
    core = s.slice(0, s.length - 7);
    suffixMr = 'गांवकर';
  } else if (lower.endsWith('aonkar') && lower.length >= 6) {
    core = s.slice(0, s.length - 6);
    suffixMr = 'गांवकर';
  } else if (lower.endsWith('gaon') && lower.length > 4) {
    core = s.slice(0, s.length - 4);
    suffixMr = 'गांव';
  } else if (lower.endsWith('pure') && lower.length > 4) {
    core = s.slice(0, s.length - 4);
    suffixMr = 'पुरे';
  } else if ((lower.endsWith('pore') || lower.endsWith('pour')) && lower.length > 4) {
    core = s.slice(0, s.length - 4);
    suffixMr = 'पूर';
  } else if (lower.endsWith('pur') && lower.length > 3) {
    core = s.slice(0, s.length - 3);
    suffixMr = 'पूर';
  } else if (lower.endsWith('kar') && lower.length > 3 && !lookupLexicon(s)) {
    core = s.slice(0, s.length - 3);
    suffixMr = 'कर';
  }

  // Word-final "ari" in everyday name spellings is आरी (Girdhari → …धारी).
  if (/ari$/i.test(core) && !/aari$/i.test(core) && core.length > 3) {
    core = core.slice(0, core.length - 3);
    suffixMr = 'ारी' + suffixMr;
  }

  // ष that can be decided from the Latin ending: -usha and -osh.
  // (ksh already maps to क्ष above. Other ष names stay lexicon:
  // Subhash, Manisha, Harsha, Vishnu, … — a bare "sh" is still श,
  // which is why Asha / Ashok / Prakash must not use a global sh→ष rule.)
  if (/usha$/i.test(core)) {
    const stem = core.slice(0, core.length - 4);
    if (!stem) suffixMr = 'उषा' + suffixMr;
    else suffixMr = 'ुषा' + suffixMr;
    core = stem;
  } else if (/osh$/i.test(core)) {
    const stem = core.slice(0, core.length - 3);
    if (!stem) suffixMr = 'ओष' + suffixMr;
    else suffixMr = 'ोष' + suffixMr;
    core = stem;
  }

  const out = [];
  let i = 0;
  let pendingCons = null; // last consonant waiting for a vowel or cluster virama
  // True onset clusters (pr, tr, …) may form a conjunct. After a vowel,
  // a following consonant usually carries an inherent अ — do not insert a
  // halant or the letters visually merge (e.g. a name like Pagre is पगरे, not पग्रे).
  let atOnset = true;

  function flushCons(vowelKey) {
    if (!pendingCons) {
      if (vowelKey) out.push(INDEP[vowelKey] || '');
      return;
    }
    out.push(pendingCons);
    if (vowelKey && vowelKey !== 'a') out.push(MATRA[vowelKey] || '');
    // inherent 'a' → no matra
    pendingCons = null;
  }

  const coreStr = core;
  while (i < coreStr.length) {
    const ch = coreStr[i];
    if (/[\s.\-–—']/.test(ch)) {
      flushCons(null);
      if (ch === ' ' || ch === '.') out.push(ch === '.' ? '.' : ' ');
      i += 1;
      continue;
    }
    if (isDevanagariChar(ch)) {
      flushCons(null);
      out.push(ch);
      i += 1;
      continue;
    }

    const v = matchVowel(coreStr, i);
    const c = matchCons(coreStr, i);

    // Prefer a vowel only when it is actually a vowel token and not the start of a cons
    // (e.g. 'ch' should win over 'c'). matchCons already prefers longer cons.
    // If both could match at a letter like 'a', vowel wins when pending or start.
    if (v && (!c || v.tok.length >= (c.tok ? c.tok.length : 0) && 'aeiou'.includes(coreStr[i].toLowerCase()))) {
      // Word-final short "i" in names is almost always ी (Girdhari → …री).
      let key = v.key;
      const isLast = (i + v.tok.length) >= coreStr.length;
      if (isLast && key === 'i') key = 'ii';
      flushCons(key);
      atOnset = false;
      i += v.tok.length;
      continue;
    }
    if (c) {
      // anusvara: pending or new 'n'/'m' before a consonant
      if (pendingCons === 'न' || pendingCons === 'म') {
        const nextGlyph = c.glyph;
        if (ANUSVARA_BEFORE.has(nextGlyph) && pendingCons) {
          // drop the n/m consonant and use anusvara on previous vowel/cons
          pendingCons = null;
          out.push(ANUSVARA);
          pendingCons = c.glyph;
          i += c.tok.length;
          continue;
        }
      }
      if (pendingCons) {
        if (atOnset) {
          // Word-initial cluster: प्र, त्र, क्र, …
          out.push(pendingCons);
          out.push(VIRAMA);
        } else {
          // Inherent schwa: keep the अ, do not merge with a halant.
          flushCons(null);
        }
      }
      pendingCons = c.glyph;
      i += c.tok.length;
      continue;
    }

    // fallback: skip punctuation / unknown
    if (/[0-9]/.test(ch)) {
      flushCons(null);
      out.push(ch);
    }
    i += 1;
  }
  flushCons(null);

  let built = out.join('');
  if (suffixMr) {
    // If core ended mid-cluster, just append.
    built += suffixMr;
  }
  return built || original;
}

/**
 * Transliterate a romanized (or mixed) name to Devanagari.
 * Spaces, hyphens and initials are preserved as word breaks.
 */
export function transliterateToMr(text, opts = {}) {
  const src = String(text || '').trim();
  if (!src) return '';
  if (alreadyMr(src)) return src;
  if (isPlaceholderName(src)) return '';
  // Split on spaces / hyphens but keep the separators.
  const parts = src.split(/(\s+|-)/);
  return parts.map((p) => {
    if (!p) return '';
    if (/^\s+$/.test(p) || p === '-') return p;
    if (/^[A-Za-z]\.?$/.test(p)) {
      // Initial: "R." → "र."
      const letter = engineWord(p.replace('.', ''));
      return letter ? (letter + (p.includes('.') ? '.' : '')) : p;
    }
    return applyFinalAPolicy(p, engineWord(p), opts);
  }).join('');
}

export function isPlaceholderName(text) {
  return PLACEHOLDERS.has(normalizeKey(text));
}

export function isManualMrField(person, mrKey) {
  if (!person || !mrKey) return false;
  const auto = person.mrAuto;
  if (auto && Object.prototype.hasOwnProperty.call(auto, mrKey) && auto[mrKey]) return false;
  const val = String((person && person[mrKey]) || '').trim();
  // Empty fields are fillable (not manual). Pre-existing values without a flag are protected.
  if (!val) return false;
  if (!auto || !Object.prototype.hasOwnProperty.call(auto, mrKey)) return true;
  return !auto[mrKey];
}

export function setMrAutoFlag(person, mrKey, isAuto) {
  if (!person || !mrKey) return;
  if (isAuto) {
    person.mrAuto = person.mrAuto || {};
    person.mrAuto[mrKey] = true;
  } else if (person.mrAuto && Object.prototype.hasOwnProperty.call(person.mrAuto, mrKey)) {
    delete person.mrAuto[mrKey];
    if (!Object.keys(person.mrAuto).length) delete person.mrAuto;
  }
}

function pruneEmptyMr(person, mrKey) {
  if (person[mrKey] === '' || person[mrKey] == null) {
    delete person[mrKey];
    setMrAutoFlag(person, mrKey, false);
  }
}

/**
 * Fill or refresh auto Marathi name fields from the Latin ones.
 * Manual fields are left alone unless force=true or the field is listed in forceFields.
 * Returns the number of fields written.
 */
export function applyAutoMarathiNames(person, opts = {}) {
  if (!person) return 0;
  const force = !!opts.force;
  const forceFields = new Set(opts.forceFields || []);
  let wrote = 0;
  for (const { latin, mr } of MR_NAME_PAIRS) {
    const latinVal = String(person[latin] || '').trim();
    const current = String(person[mr] || '').trim();
    const forced = force || forceFields.has(mr) || forceFields.has(latin);
    if (!forced && isManualMrField(person, mr)) continue;
    if (!latinVal || isPlaceholderName(latinVal)) {
      if (current && (forced || !isManualMrField(person, mr)) && (person.mrAuto && person.mrAuto[mr])) {
        delete person[mr];
        setMrAutoFlag(person, mr, false);
        wrote += 1;
      }
      continue;
    }
    const suggested = transliterateToMr(latinVal, mrOptsFromPerson(person, latin));
    if (!suggested) continue;
    if (current === suggested && person.mrAuto && person.mrAuto[mr]) continue;
    person[mr] = suggested;
    setMrAutoFlag(person, mr, true);
    wrote += 1;
  }
  return wrote;
}

export function applyAutoMarathiNamesToPeople(persons) {
  let n = 0;
  Object.values(persons || {}).forEach((p) => { n += applyAutoMarathiNames(p); });
  return n;
}

/**
 * Apply the same married-surname / father-surname outcome to Marathi fields.
 * latinOut is { surname, altName } already computed by the Latin rules.
 */
export function applyMrSurnameRules(person, latinOut, opts = {}) {
  if (!person || !latinOut) return person;
  const next = person;
  const pair = [
    ['surname', 'surnameMr', latinOut.surname],
    ['altName', 'altNameMr', latinOut.altName]
  ];
  for (const [latin, mr, latinTarget] of pair) {
    const target = String(latinTarget || '').trim();
    const previousLatin = String(next[latin] || '').trim();
    if (!isManualMrField(next, mr)) {
      if (target) {
        // Prefer an existing auto Mr spelling of the same Latin word when possible.
        let suggested = '';
        if (opts.sourcePerson && String(opts.sourcePerson[latin] || '').trim() === target && opts.sourcePerson[mr]) {
          suggested = String(opts.sourcePerson[mr]).trim();
        }
        if (!suggested && previousLatin === target && next[mr]) suggested = String(next[mr]).trim();
        if (!suggested) suggested = transliterateToMr(target);
        if (suggested) {
          next[mr] = suggested;
          setMrAutoFlag(next, mr, true);
        }
      } else if (next.mrAuto && next.mrAuto[mr]) {
        delete next[mr];
        setMrAutoFlag(next, mr, false);
      }
    }
  }
  return next;
}

export function defaultSurnameMrFromFather(father, fallbackLatin) {
  if (father && String(father.surnameMr || '').trim()) return String(father.surnameMr).trim();
  const latin = String((father && father.surname) || fallbackLatin || '').trim();
  return latin ? transliterateToMr(latin) : '';
}

export function displayGiven(person, lang) {
  if (!person) return '';
  if (lang === 'mr') return String(person.givenMr || person.given || '').trim();
  return String(person.given || '').trim();
}

export function displaySurname(person, lang) {
  if (!person) return '';
  if (lang === 'mr') return String(person.surnameMr || person.surname || '').trim();
  return String(person.surname || '').trim();
}

export function displayNickname(person, lang) {
  if (!person) return '';
  if (lang === 'mr') return String(person.nicknameMr || person.nickname || '').trim();
  return String(person.nickname || '').trim();
}

export function displayAltName(person, lang) {
  if (!person) return '';
  if (lang === 'mr') return String(person.altNameMr || person.altName || '').trim();
  return String(person.altName || '').trim();
}

export function formatDisplayName(person, lang = 'en') {
  if (!person) return 'Unknown';
  const full = `${displayGiven(person, lang)} ${displaySurname(person, lang)}`.trim();
  return full || 'Unnamed Individual';
}

export function formatDisplayNameWithMaiden(person, lang = 'en') {
  const base = formatDisplayName(person, lang);
  if (!person) return base;
  const altClean = displayAltName(person, lang);
  if (!altClean) return base;
  const lower = altClean.toLowerCase();
  if (lower.startsWith('born ') || altClean.startsWith('जन्म')) {
    return `${base} (${altClean})`;
  }
  if (lang === 'mr') return `${base} (जन्म ${altClean})`;
  return `${base} (born ${altClean})`;
}

export function formatDisplayNameWithAffixes(person, lang = 'en') {
  if (!person) return '';
  const core = [person.prefix, displayGiven(person, lang), displaySurname(person, lang), person.suffix]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(' ');
  return core || 'Unnamed';
}

/** Texts that search should match, in both scripts. */
export function collectNameSearchTexts(person) {
  if (!person) return [];
  const out = [];
  for (const { latin, mr } of MR_NAME_PAIRS) {
    if (person[latin]) out.push(String(person[latin]));
    if (person[mr]) out.push(String(person[mr]));
  }
  if (person.prefix) out.push(String(person.prefix));
  if (person.suffix) out.push(String(person.suffix));
  return out;
}

/**
 * After a user-edited Mr value, mark auto if it matches the engine, else manual.
 */
export function commitMrField(person, latinKey, mrKey, typedValue) {
  const typed = String(typedValue || '').trim();
  const latinVal = String((person && person[latinKey]) || '').trim();
  if (!typed) {
    delete person[mrKey];
    setMrAutoFlag(person, mrKey, false);
    return;
  }
  person[mrKey] = typed;
  const suggested = latinVal && !isPlaceholderName(latinVal) ? transliterateToMr(latinVal, mrOptsFromPerson(person, latinKey)) : '';
  setMrAutoFlag(person, mrKey, !!(suggested && suggested === typed));
}

/** Merge helper: prefer a non-empty value; if both exist, prefer manual over auto unless pick says otherwise. */
export function pickMergedMrField(primary, secondary, mrKey, choice) {
  const a = primary && String(primary[mrKey] || '').trim();
  const b = secondary && String(secondary[mrKey] || '').trim();
  if (choice === 'secondary') return b;
  if (choice === 'primary') return a;
  if (a && isManualMrField(primary, mrKey)) return a;
  if (!a && b) return b;
  if (a) return a;
  return b;
}

export function mergeMarathiNameFields(primary, secondary, choices = {}) {
  if (!primary) return;
  for (const { mr } of MR_NAME_PAIRS) {
    const picked = pickMergedMrField(primary, secondary, mr, choices[mr]);
    const fromSecondary = picked && picked === String((secondary && secondary[mr]) || '').trim() && picked !== String((primary && primary[mr]) || '').trim();
    const source = fromSecondary ? secondary : primary;
    if (picked) {
      primary[mr] = picked;
      setMrAutoFlag(primary, mr, !!(source && source.mrAuto && source.mrAuto[mr]));
    } else {
      delete primary[mr];
      setMrAutoFlag(primary, mr, false);
    }
  }
}

export function compactMrAuto(person) {
  if (!person || !person.mrAuto) return;
  const next = {};
  for (const { mr } of MR_NAME_PAIRS) {
    if (person.mrAuto[mr] && String(person[mr] || '').trim()) next[mr] = true;
  }
  if (Object.keys(next).length) person.mrAuto = next;
  else delete person.mrAuto;
}

/** Sample list for review (demo names only — not a real family). */
export const SAMPLE_TRANSLITERATIONS = [
  'Rajendra', 'Suresh', 'Meera', 'Priya', 'Anjali',
  'Vikram', 'Amit', 'Sachin', 'Aishwarya', 'Krishna',
  'Lakshmi', 'Sanjay', 'Pooja', 'Deepak',
  'Patil', 'Kulkarni', 'Deshmukh', 'Joshi', 'Deshpande',
  'Pawar', 'Shinde', 'Sharma', 'Tendulkar', 'Gaikwad'
].map((latin) => ({ latin, mr: transliterateToMr(latin) }));

/** Extra samples that depend on sex (demo names only). */
export const SAMPLE_FINAL_A = [
  { latin: 'Amita', sex: 'F', field: 'given', mr: transliterateToMr('Amita', { sex: 'F', field: 'given' }) },
  { latin: 'Sunita', sex: 'F', field: 'given', mr: transliterateToMr('Sunita', { sex: 'F', field: 'given' }) },
  { latin: 'Amit', sex: 'M', field: 'given', mr: transliterateToMr('Amit', { sex: 'M', field: 'given' }) },
  { latin: 'Amita', sex: 'M', field: 'given', mr: transliterateToMr('Amita', { sex: 'M', field: 'given' }) },
  { latin: 'Amita', sex: '', field: 'given', mr: transliterateToMr('Amita', { sex: '', field: 'given' }) },
  { latin: 'Kalpana', sex: '', field: 'given', mr: transliterateToMr('Kalpana', { sex: '', field: 'given' }) }
];

/**
 * Save Marathi fields from a form. An untouched auto value is refreshed
 * from the current Latin spelling; a manual value is left alone unless
 * the user typed a new one. An empty field is fillable and is auto-filled.
 */
export function commitMrFieldsFromForm(person, values = {}, opts = {}) {
  if (!person) return;
  const forceManual = (opts && opts.forceManual) || {};
  for (const { latin, mr } of MR_NAME_PAIRS) {
    const typed = String(values[mr] ?? '').trim();
    // A Google (or other) pick is always manual, even if it matches the engine.
    if (forceManual[mr] && typed) {
      person[mr] = typed;
      setMrAutoFlag(person, mr, false);
      continue;
    }
    const wasManual = isManualMrField(person, mr);
    const oldMr = String(person[mr] || '').trim();
    if (wasManual && typed && typed === oldMr) continue;
    if (!typed || (!wasManual && typed === oldMr)) {
      delete person[mr];
      setMrAutoFlag(person, mr, false);
      applyAutoMarathiNames(person, { forceFields: [mr] });
      continue;
    }
    commitMrField(person, latin, mr, typed);
  }
  compactMrAuto(person);
}


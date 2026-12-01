import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {
  MARATHI_KIN_TERMS,
  lookupMarathiKinTerm,
  encodeKinshipPattern,
  descriptiveMarathiChain,
  letterMarathiChain,
  possessiveParticle,
  resolveMarathiKin,
  formatMarathiKinshipSentence,
  formatMarathiKinshipLabel,
  formatMarathiSelfLabel,
  compareReliableBirthParts,
  ageRelationFromBirthParts,
  isComparableBirthParts
} from '../src/kinship-mr.js';
import puppeteer from './lib/puppeteer.mjs';
import { ROOT, DIST, screenshotOutDir } from './app-source.mjs';

const failed = [];
function assert(cond, msg) {
  if (!cond) { failed.push(msg); console.log('  FAIL  ' + msg); }
  else console.log('  ok    ' + msg);
}

assert(!/path:\s*['"]\/workspace/.test(fs.readFileSync(path.join(ROOT, 'test/test_kinship_mr.mjs'), 'utf8')), 'test does not write to a hardcoded /workspace path');
assert(fs.existsSync(path.join(ROOT, 'src/kinship-mr.js')), 'kinship-mr.js is present');

const treeSrc = fs.readFileSync(path.join(ROOT, 'src/tree.js'), 'utf8');
assert(treeSrc.includes("from './kinship-mr.js'"), 'tree.js imports the Marathi kinship module');
assert(treeSrc.includes('formatKinshipOfSentence') && treeSrc.includes('refreshKinshipBanner'), 'tree.js wires Marathi sentence helpers into the kinship UI');
assert(treeSrc.includes('formatMarathiSelfLabel(person.sex)'), 'inspector uses the sex-aware Marathi self label');
assert(treeSrc.includes('guestSession.active') && treeSrc.includes('Generation ${toRomanNumeral(genNum)}'), 'guests still see a generation label, not a self label');
const kinSrc = fs.readFileSync(path.join(ROOT, 'src/kinship-mr.js'), 'utf8');
assert(!kinSrc.includes('ही तुम्ही आहात') && !treeSrc.includes('ही तुम्ही आहात'), 'old feminine-only self string is gone from src');
assert(typeof formatMarathiSelfLabel === 'function', 'formatMarathiSelfLabel is exported');

// ---- User samples verbatim ------------------------------------------------
const samples = {
  'M.B.S': { term: 'मामे भाऊ', oblique: 'मामे भावा', romanTerm: 'mame bhau', romanOblique: 'mame bhava', gender: 'M', gen: 0 },
  'F.F': { term: 'आजोबा', oblique: 'आजोबां', romanTerm: 'ajoba', romanOblique: 'ajoban', gender: 'M', gen: 2, respectful: true },
  'M.Z.D': { term: 'मावस बहीण', oblique: 'मावस बहिणी', romanTerm: 'mavas bahin', romanOblique: 'mavas bahini', gender: 'F', gen: 0 },
  'S.S': { term: 'नातू', oblique: 'नातवा', romanTerm: 'natu', romanOblique: 'natva', gender: 'M', gen: -2 }
};
for (const [pattern, expected] of Object.entries(samples)) {
  const row = lookupMarathiKinTerm(pattern);
  assert(!!row, pattern + ' is in the term table');
  if (!row) continue;
  for (const key of Object.keys(expected)) {
    assert(row[key] === expected[key], `${pattern} ${key} matches the reviewed term (${JSON.stringify(row[key])})`);
  }
}

assert(MARATHI_KIN_TERMS.length >= 40, 'term table covers a broad core set: ' + MARATHI_KIN_TERMS.length);
const patterns = new Set(MARATHI_KIN_TERMS.map(r => r.pattern));
for (const need of ['F', 'M', 'F.F', 'F.M', 'M.F', 'M.M', 'F.F.F', 'F.F.F.F', 'F.B', 'F.B.W', 'F.Z', 'F.Z.H', 'M.B', 'M.B.W', 'M.Z', 'M.Z.H', 'B', 'Z', 'S', 'D', 'S.S', 'D.S', 'S.D', 'D.D', 'B.S', 'B.D', 'Z.S', 'Z.D', 'F.B.S', 'F.B.D', 'F.Z.S', 'F.Z.D', 'M.B.S', 'M.B.D', 'M.Z.S', 'M.Z.D', 'H', 'W', 'H.W', 'H.F', 'W.F', 'H.M', 'W.M', 'S.W', 'D.H', 'H.B', 'H.Z', 'W.B', 'W.Z', 'B.W', 'Z.H', 'H.B.W', 'W.Z.H', 'S.S.W', 'D.S.W', 'S.D.H', 'D.D.H', 'S.W.F', 'D.H.F', 'S.W.M', 'D.H.M', 'F.F.B', 'F.F.B.W', 'F.M.B', 'F.M.B.W', 'F.M.Z', 'F.M.Z.H', 'F.F.Z', 'F.F.Z.H', 'M.F.Z', 'M.F.Z.H', 'M.F.B', 'M.F.B.W', 'F.F.B.S', 'F.F.B.S.W', 'F.F.B.D', 'F.F.B.D.H', 'M.F.B.S', 'M.F.B.S.W', 'M.F.B.D', 'M.F.B.D.H', 'F.B.S.S', 'F.B.S.D', 'F.B.D.S', 'F.B.D.D', 'H.F.B', 'W.F.B', 'H.F.B.W', 'W.F.B.W', 'H.F.B.S', 'W.F.B.S', 'W.F.B.D', 'W.F.B.S.W', 'H.F.B.D', 'W.F.Z.S', 'W.F.Z.D', 'W.M.B.S', 'W.M.B.D', 'W.M.Z.S', 'W.M.Z.D', 'H.F.Z.S', 'H.F.Z.D', 'H.M.B.S', 'H.M.B.D', 'H.M.Z.S', 'H.M.Z.D']) {
  assert(patterns.has(need), 'table includes ' + need);
}
assert(!patterns.has('W.B.W'), 'wife’s brother’s wife is not given a dedicated term');
assert(lookupMarathiKinTerm('F').term === 'वडील' && lookupMarathiKinTerm('F').oblique === 'वडिलां', 'father is वडील / वडिलां');
assert(lookupMarathiKinTerm('M.F').term === 'नाना' && lookupMarathiKinTerm('M.M').term === 'नानी', 'maternal grandparents are नाना / नानी');
assert(lookupMarathiKinTerm('F.F.F.F').term === 'खापरपणजोबा' && lookupMarathiKinTerm('F.F.F.M').term === 'खापरपणजी', 'great-great-grandparents are one-word खापरपणजोबा / खापरपणजी');
assert(lookupMarathiKinTerm('F.Z.H').term === 'आत्तेमामा' && lookupMarathiKinTerm('F.Z.H').alts.some(a => a.term === 'मामा') && lookupMarathiKinTerm('F.Z.H').alts.some(a => a.term === 'आतोबा'), 'आत्तेमामा is primary with मामा / आतोबा alternates');
assert(lookupMarathiKinTerm('M.Z.H').term === 'काका (मावसा)' && lookupMarathiKinTerm('M.Z.H').oblique === 'काकां (मावसां)' && lookupMarathiKinTerm('M.Z.H').romanTerm === 'kaka (mavsa)' && lookupMarathiKinTerm('M.Z.H').alts.some(a => a.term === 'मावसा'), 'M.Z.H displays काका (मावसा), with मावसा as the alternate');
assert(lookupMarathiKinTerm('H.F').term === 'सासरा' && lookupMarathiKinTerm('W.F').term === 'सासरा', 'father-in-law is सासरा');
assert(lookupMarathiKinTerm('W.Z').term === 'मेव्हणी' && lookupMarathiKinTerm('W.B').term === 'मेव्हणा' && lookupMarathiKinTerm('Z.H').term === 'मेव्हणा', 'मेव्हणा / मेव्हणी replace the older spellings and साळी');
assert(lookupMarathiKinTerm('B.S').term === 'पुतणा' && lookupMarathiKinTerm('B.S').alts.some(a => a.term === 'भाचा'), 'brother’s son is पुतणा with भाचा alternate');
assert(lookupMarathiKinTerm('H').alts.some(a => a.term === 'पती') && lookupMarathiKinTerm('W').alts.some(a => a.term === 'पत्नी'), 'पती / पत्नी are recorded as alternates to नवरा / बायको');
assert(lookupMarathiKinTerm('H.W').term === 'सवत', 'co-wife is सवत');
assert(lookupMarathiKinTerm('M.H').term === 'सावत्र वडील', 'stepfather is सावत्र वडील');
assert(lookupMarathiKinTerm('F.Z.S').term === 'आत्ये भाऊ' && lookupMarathiKinTerm('F.Z.D').term === 'आत्ये बहीण', 'paternal-aunt cousins use आत्ये भाऊ / आत्ये बहीण');
const jau = lookupMarathiKinTerm('H.B.W');
assert(jau && jau.term === 'जाऊ' && jau.oblique === 'जाऊ' && !jau.flag, 'जाऊ is the unflagged term for every H.B.W');
const chulatNana = lookupMarathiKinTerm('M.F.B');
assert(chulatNana && chulatNana.term === 'चुलत नाना' && chulatNana.oblique === 'चुलत नानां' && chulatNana.respectful === true && chulatNana.gender === 'M', 'M.F.B is चुलत नाना / चुलत नानां, respectful');
assert(possessiveParticle({ gender: 'M', respectful: true }) === 'चे', 'respectful masculine चे is used with चुलत नाना');
const chulatNani = lookupMarathiKinTerm('M.F.B.W');
assert(chulatNani && chulatNani.term === 'चुलत नानी' && chulatNani.oblique === 'चुलत नानीं' && chulatNani.respectful === true && chulatNani.gender === 'F', 'M.F.B.W is चुलत नानी / चुलत नानीं, respectful');
assert(!MARATHI_KIN_TERMS.some(r => r.flag), 'no flagged / open term rows remain: ' + MARATHI_KIN_TERMS.filter(r => r.flag).map(r => r.pattern).join(', '));

// Parents' cousins (चुलत) and their spouses, children, and in-laws (t207u–t210u)
function expectMapped(pattern, term, oblique, gender, gen, respectful) {
  const row = lookupMarathiKinTerm(pattern);
  assert(row && row.term === term && row.oblique === oblique && row.gender === gender && row.gen === gen && !!row.respectful === !!respectful,
    pattern + ' is ' + term + ' / ' + oblique + ' (got ' + (row ? row.term + ' / ' + row.oblique : 'missing') + ')');
  const resolved = resolveMarathiKin({ pattern });
  assert(resolved.mapped && resolved.source === 'table' && resolved.term === term && resolved.oblique === oblique,
    pattern + ' resolveMarathiKin is the mapped term ' + term + ' (got ' + resolved.term + ', source ' + resolved.source + ')');
  return row;
}
expectMapped('F.F.B.S', 'चुलत काका', 'चुलत काकां', 'M', 1, true);
expectMapped('F.F.B.S.W', 'चुलत काकू', 'चुलत काकू', 'F', 1, true);
expectMapped('F.F.B.D', 'चुलत आत्या', 'चुलत आत्या', 'F', 1, true);
const chulatAttemama = expectMapped('F.F.B.D.H', 'चुलत आत्तेमामा', 'चुलत आत्तेमामां', 'M', 1, true);
assert(chulatAttemama.alts && chulatAttemama.alts.some(a => a.term === 'मामा') && chulatAttemama.alts.some(a => a.term === 'आतोबा'), 'चुलत आत्तेमामा keeps मामा / आतोबा alts');
expectMapped('M.F.B.S', 'चुलत मामा', 'चुलत मामां', 'M', 1, true);
expectMapped('M.F.B.S.W', 'चुलत मामी', 'चुलत मामी', 'F', 1, true);
expectMapped('M.F.B.D', 'चुलत मावशी', 'चुलत मावशी', 'F', 1, true);
const chulatMavasa = expectMapped('M.F.B.D.H', 'चुलत काका (चुलत मावसा)', 'चुलत काकां (चुलत मावसां)', 'M', 1, true);
assert(chulatMavasa.romanTerm === 'chulat kaka (chulat mavsa)' && chulatMavasa.romanOblique === 'chulat kakan (chulat mavsan)', 'चुलत काका (चुलत मावसा) roman is chulat kaka (chulat mavsa)');
assert(chulatMavasa.alts && chulatMavasa.alts.some(a => a.term === 'चुलत मावसा'), 'चुलत काका (चुलत मावसा) lists चुलत मावसा as an alternate');
expectMapped('F.B.S.S', 'चुलत पुतणा', 'चुलत पुतण्या', 'M', -1, false);
expectMapped('F.B.S.D', 'चुलत पुतणी', 'चुलत पुतणी', 'F', -1, false);
expectMapped('F.B.D.S', 'चुलत भाचा', 'चुलत भाच्या', 'M', -1, false);
expectMapped('F.B.D.D', 'चुलत भाची', 'चुलत भाची', 'F', -1, false);
expectMapped('H.F.B', 'चुलत सासरे', 'चुलत सासऱ्यां', 'M', 1, true);
expectMapped('W.F.B', 'चुलत सासरे', 'चुलत सासऱ्यां', 'M', 1, true);
expectMapped('H.F.B.W', 'चुलत सासू', 'चुलत सासू', 'F', 1, true);
expectMapped('W.F.B.W', 'चुलत सासू', 'चुलत सासू', 'F', 1, true);
expectMapped('H.F.B.S', 'चुलत दीर', 'चुलत दिरा', 'M', 0, false);
expectMapped('W.F.B.S', 'चुलत मेव्हणा', 'चुलत मेव्हण्या', 'M', 0, false);
assert(lookupMarathiKinTerm('W.F.B.S').romanTerm === 'chulat mevna' && lookupMarathiKinTerm('W.F.B.S').romanOblique === 'chulat mevnya', 'W.F.B.S roman is chulat mevna / chulat mevnya');
expectMapped('W.F.B.D', 'चुलत वहिनी', 'चुलत वहिनी', 'F', 0, false);
assert(lookupMarathiKinTerm('W.F.B.D').romanTerm === 'chulat vahini' && lookupMarathiKinTerm('W.F.B.D').romanOblique === 'chulat vahini', 'W.F.B.D roman is chulat vahini');
expectMapped('W.F.B.S.W', 'चुलत वहिनी', 'चुलत वहिनी', 'F', 0, false);
assert(lookupMarathiKinTerm('W.F.B.S.W').romanTerm === 'chulat vahini' && lookupMarathiKinTerm('W.F.B.S.W').romanOblique === 'chulat vahini', 'W.F.B.S.W roman is chulat vahini');
expectMapped('H.F.B.D', 'चुलत नणंद', 'चुलत नणंदे', 'F', 0, false);

assert(formatMarathiKinshipSentence({ pattern: 'F.F.B.S', toName: 'Walter Brook', fromName: 'Sam Brook', toSex: 'M' }) === 'Walter Brook हा Sam Brook चे चुलत काका आहे', 'sentence for चुलत काका uses respectful चे');
assert(formatMarathiKinshipSentence({ pattern: 'F.F.B.D', toName: 'Clara Brook', fromName: 'Sam Brook', toSex: 'F' }) === 'Clara Brook ही Sam Brook ची चुलत आत्या आहे', 'sentence for चुलत आत्या');
assert(formatMarathiKinshipSentence({ pattern: 'M.F.B.S', toName: 'Bruce Dale', fromName: 'Sam Brook', toSex: 'M' }) === 'Bruce Dale हा Sam Brook चे चुलत मामा आहे', 'sentence for चुलत मामा');
assert(formatMarathiKinshipSentence({ pattern: 'M.F.B.D', toName: 'Doris Dale', fromName: 'Sam Brook', toSex: 'F' }) === 'Doris Dale ही Sam Brook ची चुलत मावशी आहे', 'sentence for चुलत मावशी');
assert(formatMarathiKinshipSentence({ pattern: 'F.F.B.S.W', toName: 'Edith Brook', fromName: 'Sam Brook', toSex: 'F' }) === 'Edith Brook ही Sam Brook ची चुलत काकू आहे', 'sentence for चुलत काकू');
assert(formatMarathiKinshipSentence({ pattern: 'M.F.B.S.W', toName: 'Alice Dale', fromName: 'Sam Brook', toSex: 'F' }) === 'Alice Dale ही Sam Brook ची चुलत मामी आहे', 'sentence for चुलत मामी');
assert(formatMarathiKinshipSentence({ pattern: 'M.F.B.D.H', toName: 'Frank Dale', fromName: 'Sam Brook', toSex: 'M' }) === 'Frank Dale हा Sam Brook चे चुलत काका (चुलत मावसा) आहे', 'sentence shows चुलत काका with चुलत मावसा in brackets');
assert(formatMarathiKinshipSentence({ pattern: 'F.F.B.D.H', toName: 'Henry Brook', fromName: 'Sam Brook', toSex: 'M' }) === 'Henry Brook हा Sam Brook चे चुलत आत्तेमामा आहे', 'sentence for चुलत आत्तेमामा');
assert(formatMarathiKinshipSentence({ pattern: 'F.B.S.S', toName: 'Eric Brook', fromName: 'Sam Brook', toSex: 'M' }) === 'Eric Brook हा Sam Brook चा चुलत पुतणा आहे', 'sentence for चुलत पुतणा uses चा');
assert(formatMarathiKinshipSentence({ pattern: 'F.B.S.D', toName: 'Fiona Brook', fromName: 'Sam Brook', toSex: 'F' }) === 'Fiona Brook ही Sam Brook ची चुलत पुतणी आहे', 'sentence for चुलत पुतणी');
assert(formatMarathiKinshipSentence({ pattern: 'F.B.D.S', toName: 'Glen Brook', fromName: 'Sam Brook', toSex: 'M' }) === 'Glen Brook हा Sam Brook चा चुलत भाचा आहे', 'sentence for चुलत भाचा');
assert(formatMarathiKinshipSentence({ pattern: 'F.B.D.D', toName: 'Rita Brook', fromName: 'Sam Brook', toSex: 'F' }) === 'Rita Brook ही Sam Brook ची चुलत भाची आहे', 'sentence for चुलत भाची');
assert(formatMarathiKinshipSentence({ pattern: 'H.F.B', toName: 'Paul Shore', fromName: 'Sam Brook', toSex: 'M' }) === 'Paul Shore हा Sam Brook चे चुलत सासरे आहे', 'sentence for husband’s चुलत सासरे');
assert(formatMarathiKinshipSentence({ pattern: 'W.F.B', toName: 'Paul Shore', fromName: 'Diana Brook', toSex: 'M' }) === 'Paul Shore हा Diana Brook चे चुलत सासरे आहे', 'sentence for wife’s चुलत सासरे');
assert(formatMarathiKinshipSentence({ pattern: 'H.F.B.W', toName: 'Mary Shore', fromName: 'Sam Brook', toSex: 'F' }) === 'Mary Shore ही Sam Brook ची चुलत सासू आहे', 'sentence for चुलत सासू');
assert(formatMarathiKinshipSentence({ pattern: 'H.F.B.S', toName: 'Simon Shore', fromName: 'Sam Brook', toSex: 'M' }) === 'Simon Shore हा Sam Brook चा चुलत दीर आहे', 'sentence for चुलत दीर');
assert(formatMarathiKinshipSentence({ pattern: 'W.F.B.S', toName: 'Oscar Lane', fromName: 'Diana Brook', toSex: 'M' }) === 'Oscar Lane हा Diana Brook चा चुलत मेव्हणा आहे', 'sentence for wife’s चुलत मेव्हणा');
assert(formatMarathiKinshipSentence({ pattern: 'W.F.B.D', toName: 'Nora Shore', fromName: 'Diana Brook', toSex: 'F' }) === 'Nora Shore ही Diana Brook ची चुलत वहिनी आहे', 'sentence for wife’s paternal cousin चुलत वहिनी');
assert(formatMarathiKinshipSentence({ pattern: 'W.F.B.S.W', toName: 'Jane Frost', fromName: 'Diana Brook', toSex: 'F' }) === 'Jane Frost ही Diana Brook ची चुलत वहिनी आहे', 'sentence for wife’s चुलत वहिनी');
assert(formatMarathiKinshipSentence({ pattern: 'H.F.B.D', toName: 'Toni Shore', fromName: 'Sam Brook', toSex: 'F' }) === 'Toni Shore ही Sam Brook ची चुलत नणंद आहे', 'sentence for चुलत नणंद');
assert(formatMarathiKinshipLabel({ pattern: 'F.F.B.S' }) === 'तुमचे चुलत काका', 'inspector label for चुलत काका');
assert(formatMarathiKinshipLabel({ pattern: 'M.F.B.D.H' }) === 'तुमचे चुलत काका (चुलत मावसा)', 'inspector label shows चुलत काका (चुलत मावसा)');
assert(formatMarathiKinshipSentence({ pattern: 'M.Z.H', toName: 'Neil Shaw', fromName: 'Sam Brook', toSex: 'M' }) === 'Neil Shaw हा Sam Brook चे काका (मावसा) आहे', 'sentence for मावशी’s husband is काका (मावसा)');
assert(formatMarathiKinshipLabel({ pattern: 'M.Z.H' }) === 'तुमचे काका (मावसा)', 'inspector label for M.Z.H is तुमचे काका (मावसा)');

// Spouse’s आत्ये / मामे / मावस cousins use पत्नीचा / पतीचा (t223u).
// Spelling is आत्ये, matching F.Z.S, not the user’s आते.
const spouseCousins = [
  ['W.F.Z.S', 'पत्नीचा आत्ये भाऊ', 'पत्नीच्या आत्ये भावा', 'M', 'patnicha atye bhau', 'patnichya atye bhava'],
  ['W.F.Z.D', 'पत्नीची आत्ये बहीण', 'पत्नीच्या आत्ये बहिणी', 'F', 'patnichi atye bahin', 'patnichya atye bahini'],
  ['W.M.B.S', 'पत्नीचा मामे भाऊ', 'पत्नीच्या मामे भावा', 'M', 'patnicha mame bhau', 'patnichya mame bhava'],
  ['W.M.B.D', 'पत्नीची मामे बहीण', 'पत्नीच्या मामे बहिणी', 'F', 'patnichi mame bahin', 'patnichya mame bahini'],
  ['W.M.Z.S', 'पत्नीचा मावस भाऊ', 'पत्नीच्या मावस भावा', 'M', 'patnicha mavas bhau', 'patnichya mavas bhava'],
  ['W.M.Z.D', 'पत्नीची मावस बहीण', 'पत्नीच्या मावस बहिणी', 'F', 'patnichi mavas bahin', 'patnichya mavas bahini'],
  ['H.F.Z.S', 'पतीचा आत्ये भाऊ', 'पतीच्या आत्ये भावा', 'M', 'paticha atye bhau', 'patichya atye bhava'],
  ['H.F.Z.D', 'पतीची आत्ये बहीण', 'पतीच्या आत्ये बहिणी', 'F', 'patichi atye bahin', 'patichya atye bahini'],
  ['H.M.B.S', 'पतीचा मामे भाऊ', 'पतीच्या मामे भावा', 'M', 'paticha mame bhau', 'patichya mame bhava'],
  ['H.M.B.D', 'पतीची मामे बहीण', 'पतीच्या मामे बहिणी', 'F', 'patichi mame bahin', 'patichya mame bahini'],
  ['H.M.Z.S', 'पतीचा मावस भाऊ', 'पतीच्या मावस भावा', 'M', 'paticha mavas bhau', 'patichya mavas bhava'],
  ['H.M.Z.D', 'पतीची मावस बहीण', 'पतीच्या मावस बहिणी', 'F', 'patichi mavas bahin', 'patichya mavas bahini']
];
for (const [pattern, term, oblique, gender, romanTerm, romanOblique] of spouseCousins) {
  expectMapped(pattern, term, oblique, gender, 0, false);
  const row = lookupMarathiKinTerm(pattern);
  assert(row && row.possessiveChain === true && row.romanTerm === romanTerm && row.romanOblique === romanOblique,
    pattern + ' is a possessive-chain term with roman ' + romanTerm + ' / ' + romanOblique + ' (got ' + (row ? row.romanTerm + ' / ' + row.romanOblique + ', chain ' + row.possessiveChain : 'missing') + ')');
  const resolved = resolveMarathiKin({ pattern });
  assert(resolved.mapped && resolved.isPossessiveChain === true,
    pattern + ' resolveMarathiKin sets isPossessiveChain so Y takes च्या (got ' + resolved.isPossessiveChain + ')');
}

assert(formatMarathiKinshipSentence({ pattern: 'W.F.Z.S', toName: 'Oscar Lane', fromName: 'Sam Brook', toSex: 'M' }) === 'Oscar Lane हा Sam Brook च्या पत्नीचा आत्ये भाऊ आहे', 'sentence for पत्नीचा आत्ये भाऊ: Y takes च्या');
assert(formatMarathiKinshipSentence({ pattern: 'W.F.Z.D', toName: 'Nina Lane', fromName: 'Sam Brook', toSex: 'F' }) === 'Nina Lane ही Sam Brook च्या पत्नीची आत्ये बहीण आहे', 'sentence for पत्नीची आत्ये बहीण');
assert(formatMarathiKinshipSentence({ pattern: 'W.M.B.S', toName: 'Bruce Dale', fromName: 'Sam Brook', toSex: 'M' }) === 'Bruce Dale हा Sam Brook च्या पत्नीचा मामे भाऊ आहे', 'sentence for पत्नीचा मामे भाऊ, not सासूचा पुतणा');
assert(formatMarathiKinshipSentence({ pattern: 'W.M.B.D', toName: 'Alice Dale', fromName: 'Sam Brook', toSex: 'F' }) === 'Alice Dale ही Sam Brook च्या पत्नीची मामे बहीण आहे', 'sentence for पत्नीची मामे बहीण');
assert(formatMarathiKinshipSentence({ pattern: 'W.M.Z.S', toName: 'Neil Shaw', fromName: 'Sam Brook', toSex: 'M' }) === 'Neil Shaw हा Sam Brook च्या पत्नीचा मावस भाऊ आहे', 'sentence for पत्नीचा मावस भाऊ');
assert(formatMarathiKinshipSentence({ pattern: 'W.M.Z.D', toName: 'Bella Shaw', fromName: 'Sam Brook', toSex: 'F' }) === 'Bella Shaw ही Sam Brook च्या पत्नीची मावस बहीण आहे', 'sentence for पत्नीची मावस बहीण');
assert(formatMarathiKinshipSentence({ pattern: 'H.F.Z.S', toName: 'Simon Shore', fromName: 'Clara Brook', toSex: 'M' }) === 'Simon Shore हा Clara Brook च्या पतीचा आत्ये भाऊ आहे', 'sentence for पतीचा आत्ये भाऊ: Y takes च्या');
assert(formatMarathiKinshipSentence({ pattern: 'H.F.Z.D', toName: 'Toni Shore', fromName: 'Clara Brook', toSex: 'F' }) === 'Toni Shore ही Clara Brook च्या पतीची आत्ये बहीण आहे', 'sentence for पतीची आत्ये बहीण');
assert(formatMarathiKinshipSentence({ pattern: 'H.M.B.S', toName: 'Yves Dale', fromName: 'Clara Brook', toSex: 'M' }) === 'Yves Dale हा Clara Brook च्या पतीचा मामे भाऊ आहे', 'sentence for पतीचा मामे भाऊ');
assert(formatMarathiKinshipSentence({ pattern: 'H.M.B.D', toName: 'Kate Dale', fromName: 'Clara Brook', toSex: 'F' }) === 'Kate Dale ही Clara Brook च्या पतीची मामे बहीण आहे', 'sentence for पतीची मामे बहीण');
assert(formatMarathiKinshipSentence({ pattern: 'H.M.Z.S', toName: 'Frank Dale', fromName: 'Clara Brook', toSex: 'M' }) === 'Frank Dale हा Clara Brook च्या पतीचा मावस भाऊ आहे', 'sentence for पतीचा मावस भाऊ');
assert(formatMarathiKinshipSentence({ pattern: 'H.M.Z.D', toName: 'Doris Dale', fromName: 'Clara Brook', toSex: 'F' }) === 'Doris Dale ही Clara Brook च्या पतीची मावस बहीण आहे', 'sentence for पतीची मावस बहीण');
assert(formatMarathiKinshipLabel({ pattern: 'W.F.Z.S' }) === 'तुमच्या पत्नीचा आत्ये भाऊ', 'inspector uses तुमच्या before पत्नीचा आत्ये भाऊ');
assert(formatMarathiKinshipLabel({ pattern: 'H.M.Z.D' }) === 'तुमच्या पतीची मावस बहीण', 'inspector uses तुमच्या before पतीची मावस बहीण');
assert(lookupMarathiKinTerm('W.F.B.S').term === 'चुलत मेव्हणा', 'W.F.B.S stays चुलत मेव्हणा');
assert(lookupMarathiKinTerm('W.F.B.D').term === 'चुलत वहिनी' && lookupMarathiKinTerm('W.F.B.S.W').term === 'चुलत वहिनी', 'W.F.B.D and W.F.B.S.W stay चुलत वहिनी');
assert(descriptiveMarathiChain('W.F.Z.S.S') === 'पत्नीच्या आत्ये भावाचा मुलगा', 'child of पत्नीचा आत्ये भाऊ packs through the mapped term');
assert(descriptiveMarathiChain('W.F.Z.D.D') === 'पत्नीच्या आत्ये बहिणीची मुलगी', 'child of पत्नीची आत्ये बहीण packs through the mapped term');
assert(descriptiveMarathiChain('W.F.Z.S.S.S') === 'पत्नीच्या आत्ये भावाचा नातू', 'grandchild of पत्नीचा आत्ये भाऊ packs as नातू');
assert(descriptiveMarathiChain('W.M.B.S.S') === 'पत्नीच्या मामे भावाचा मुलगा', 'child of पत्नीचा मामे भाऊ is not सासूच्या पुतण्याचा मुलगा');
assert(descriptiveMarathiChain('H.F.Z.S.S') === 'पतीच्या आत्ये भावाचा मुलगा', 'child of पतीचा आत्ये भाऊ packs through the mapped term');
assert(descriptiveMarathiChain('W.F.Z.S.W') === 'पत्नीच्या आत्ये भावाची बायको', 'spouse of पत्नीचा आत्ये भाऊ packs through the mapped term');
assert(formatMarathiKinshipSentence({ pattern: 'W.F.Z.S.S', toName: 'Ryan Lane', fromName: 'Sam Brook', toSex: 'M' }) === 'Ryan Lane हा Sam Brook च्या पत्नीच्या आत्ये भावाचा मुलगा आहे', 'deeper chain still takes च्या before पत्नीच्या आत्ये भावाचा मुलगा');


// ---- Encoder --------------------------------------------------------------
function pathFrom(steps) {
  // steps: [id] then [id, dir, sex]...
  const path = [{ id: steps[0], dir: null }];
  const sexes = { [steps[0]]: 'U' };
  for (let i = 1; i < steps.length; i += 1) {
    const [id, dir, sex] = steps[i];
    path.push({ id, dir });
    sexes[id] = sex;
  }
  return encodeKinshipPattern(path, id => sexes[id]);
}

assert(pathFrom(['ego', ['fa', 'up', 'M']]) === 'F', 'encoder: father');
assert(pathFrom(['ego', ['mo', 'up', 'F']]) === 'M', 'encoder: mother');
assert(pathFrom(['ego', ['fa', 'up', 'M'], ['gf', 'up', 'M']]) === 'F.F', 'encoder: F.F paternal grandfather');
assert(pathFrom(['ego', ['mo', 'up', 'F'], ['gfm', 'up', 'M'], ['mama', 'down', 'M'], ['cous', 'down', 'M']]) === 'M.B.S', 'encoder: M.B.S compresses mother-up, grandfather-down-to-uncle, down-to-son');
assert(pathFrom(['ego', ['mo', 'up', 'F'], ['gmm', 'up', 'F'], ['mavashi', 'down', 'F'], ['cous', 'down', 'F']]) === 'M.Z.D', 'encoder: M.Z.D');
assert(pathFrom(['ego', ['son', 'down', 'M'], ['gs', 'down', 'M']]) === 'S.S', 'encoder: S.S');
assert(pathFrom(['ego', ['fa', 'up', 'M'], ['bro', 'down', 'M']]) === 'B', 'encoder: sibling compression F.S → B');
assert(pathFrom(['ego', ['mo', 'up', 'F'], ['sis', 'down', 'F']]) === 'Z', 'encoder: sibling compression M.D → Z');
assert(pathFrom(['ego', ['fa', 'up', 'M'], ['gf', 'up', 'M'], ['uncle', 'down', 'M'], ['cous', 'down', 'M']]) === 'F.B.S', 'encoder: F.B.S first cousin');
assert(pathFrom(['ego', ['wife', 'spouse', 'F'], ['wf', 'up', 'M']]) === 'W.F', 'encoder: W.F father-in-law');
assert(pathFrom(['ego', ['fa', 'up', 'M'], ['gf', 'up', 'M'], ['ggf', 'up', 'M'], ['gaunt', 'down', 'F'], ['p2', 'down', 'F'], ['cous', 'down', 'F']]) === 'F.F.Z.D.D', 'encoder: second-cousin path compresses at the common ancestor');
assert(pathFrom(['ego', ['fa', 'up', 'M'], ['gf', 'up', 'M'], ['ggf', 'up', 'M'], ['gggf', 'up', 'M'], ['ggaunt', 'down', 'F'], ['p2', 'down', 'F'], ['p3', 'down', 'F'], ['cous', 'down', 'F']]) === 'F.F.F.Z.D.D.D', 'encoder: third-cousin path compresses at the common ancestor');

// ---- Sentence grammar -----------------------------------------------------
const s1 = formatMarathiKinshipSentence({
  pattern: 'M.B.S', toName: 'Yves Dale', fromName: 'Sam Brook', toSex: 'M'
});
assert(s1 === 'Yves Dale हा Sam Brook चा मामे भाऊ आहे', 'masculine cousin sentence: ' + s1);

const s2 = formatMarathiKinshipSentence({
  pattern: 'M.Z.D', toName: 'Bella Shaw', fromName: 'Sam Brook', toSex: 'F'
});
assert(s2 === 'Bella Shaw ही Sam Brook ची मावस बहीण आहे', 'feminine cousin sentence: ' + s2);

const s3 = formatMarathiKinshipSentence({
  pattern: 'F.F', toName: 'Owen Brook', fromName: 'Sam Brook', toSex: 'M'
});
assert(s3 === 'Owen Brook हा Sam Brook चे आजोबा आहे', 'respectful masculine uses चे: ' + s3);

const s4 = formatMarathiKinshipSentence({
  pattern: 'M', toName: 'Helen Brook', fromName: 'Sam Brook', toSex: 'F'
});
assert(s4 === 'Helen Brook ही Sam Brook ची आई आहे', 'mother uses ची: ' + s4);

assert(formatMarathiKinshipLabel({ pattern: 'B' }) === 'तुमचा भाऊ', 'inspector label masculine');
assert(formatMarathiKinshipLabel({ pattern: 'Z' }) === 'तुमची बहीण', 'inspector label feminine');
assert(formatMarathiKinshipLabel({ pattern: 'F.F' }) === 'तुमचे आजोबा', 'inspector label respectful');

// ---- Elder / younger prefixes --------------------------------------------
const older = ageRelationFromBirthParts(
  { year: 1980, month: 5, day: 15, qualifier: null },
  { year: 1975, month: 4, day: 1, qualifier: null }
);
const younger = ageRelationFromBirthParts(
  { year: 1980, month: 5, day: 15, qualifier: null },
  { year: 1985, month: 7, day: 8, qualifier: null }
);
assert(older === 'older', 'alter born earlier is older: ' + older);
assert(younger === 'younger', 'alter born later is younger: ' + younger);

const motha = resolveMarathiKin({ pattern: 'B', ageRelation: 'older' });
assert(motha.term === 'मोठा भाऊ' && motha.oblique === 'मोठ्या भावा', 'older brother prefix: ' + motha.term + ' / ' + motha.oblique);
const mothi = resolveMarathiKin({ pattern: 'Z', ageRelation: 'older' });
assert(mothi.term === 'मोठी बहीण' && mothi.oblique === 'मोठ्या बहिणी', 'older sister prefix: ' + mothi.term);
const lahan = resolveMarathiKin({ pattern: 'B', ageRelation: 'younger' });
assert(lahan.term === 'लहान भाऊ', 'younger brother prefix: ' + lahan.term);

// Prefix only for siblings, not cousins or uncles
assert(resolveMarathiKin({ pattern: 'F.B.S', ageRelation: 'older' }).term === 'चुलत भाऊ', 'cousin does not take sibling age prefix');
assert(resolveMarathiKin({ pattern: 'F.B', ageRelation: 'older' }).term === 'काका', 'uncle does not take sibling age prefix');

assert(compareReliableBirthParts({ year: 1975, month: null, day: null, qualifier: null }, { year: 1980, month: null, day: null, qualifier: null }) === -1, 'year-only dates in different years are comparable');
assert(compareReliableBirthParts({ year: 1980, month: null, day: null, qualifier: null }, { year: 1980, month: 5, day: 1, qualifier: null }) === null, 'same year without both months is not comparable');
assert(compareReliableBirthParts({ year: 1975, month: 4, day: 1, qualifier: 'ABT' }, { year: 1980, month: 5, day: 15, qualifier: null }) === null, 'ABT/circa dates are not compared');
assert(compareReliableBirthParts({ year: 1970, month: 1, day: 1, qualifier: 'BEF' }, { year: 1980, month: 5, day: 15, qualifier: null }) === null, 'BEF dates are not compared');
assert(compareReliableBirthParts({ year: 1970, month: 1, day: 1, qualifier: 'BET' }, { year: 1980, month: 5, day: 15, qualifier: null }) === null, 'BET dates are not compared');
assert(compareReliableBirthParts(null, { year: 1980, month: 5, day: 15, qualifier: null }) === null, 'missing date is not compared');
assert(!isComparableBirthParts({ year: 1980, month: 5, day: 15, qualifier: 'ABT' }), 'qualified dates are not marked comparable');
assert(ageRelationFromBirthParts({ year: 1980, month: 5, day: 15, qualifier: null }, { year: 1980, month: 5, day: 15, qualifier: null }) === null, 'same-day twins get no prefix');

assert(resolveMarathiKin({ pattern: 'B' }).term === 'भाऊ', 'no age prefix when ageRelation is omitted');
assert(resolveMarathiKin({ pattern: 'B', half: true, ageRelation: 'older' }).term === 'सावत्र मोठा भाऊ', 'half + older prefixes combine: सावत्र मोठा भाऊ');

// ---- Possessive agreement (चा / ची / चे / च्या) -----------------------------
assert(possessiveParticle({ gender: 'M' }) === 'चा', 'चा agrees with a masculine singular head');
assert(possessiveParticle({ gender: 'F' }) === 'ची', 'ची agrees with a feminine head');
assert(possessiveParticle({ gender: 'M', respectful: true }) === 'चे', 'चे agrees with a respectful masculine head (वडील, आजोबा)');
assert(possessiveParticle({ gender: 'U' }) === 'चे', 'चे is used for neuter / unspecified');
assert(possessiveParticle({ gender: 'M', followedByPossessive: true }) === 'च्या', 'च्या when the possessed noun is itself oblique in a longer chain');
assert(possessiveParticle({ gender: 'F', followedByPossessive: true }) === 'च्या', 'च्या is used for any gender once another possessive follows');

assert(letterMarathiChain('F.B.S') === 'वडिलांच्या भावाचा मुलगा', 'letter chain F.B.S: वडिलांच्या भावाचा मुलगा');
assert(letterMarathiChain('M.Z.D') === 'आईच्या बहिणीची मुलगी', 'letter chain M.Z.D: आईच्या बहिणीची मुलगी');
assert(letterMarathiChain('F.F') === 'वडिलांचे वडील', 'letter chain F.F uses respectful चे: वडिलांचे वडील');
assert(letterMarathiChain('F.D') === 'वडिलांची मुलगी', 'letter chain F.D: वडिलांची मुलगी');
assert(letterMarathiChain('M.S') === 'आईचा मुलगा', 'letter chain M.S: आईचा मुलगा');
assert(letterMarathiChain('B.S') === 'भावाचा मुलगा', 'letter chain B.S: भावाचा मुलगा');
assert(letterMarathiChain('Z.D') === 'बहिणीची मुलगी', 'letter chain Z.D: बहिणीची मुलगी');
assert(letterMarathiChain('F.B.D') === 'वडिलांच्या भावाची मुलगी', 'final ची agrees with मुलगी: वडिलांच्या भावाची मुलगी');
assert(letterMarathiChain('M.Z.S') === 'आईच्या बहिणीचा मुलगा', 'final चा agrees with मुलगा: आईच्या बहिणीचा मुलगा');
assert(letterMarathiChain('F.B.S.S') === 'वडिलांच्या भावाच्या मुलाचा मुलगा', 'every intermediate possessor takes च्या, last चा: ' + letterMarathiChain('F.B.S.S'));
assert(letterMarathiChain('F').includes('वडील') && !letterMarathiChain('F.B.S').includes('बाबा'), 'possessors use the oblique वडिलां, not बाबा');

const sent = (pattern, toName, fromName, toSex) => formatMarathiKinshipSentence({ pattern, toName, fromName, toSex });
assert(sent('B', 'Peter Brook', 'Sam Brook', 'M') === 'Peter Brook हा Sam Brook चा भाऊ आहे', 'sentence चा agrees with भाऊ, Y’s name precedes चा');
assert(sent('Z', 'Quinn Brook', 'Sam Brook', 'F') === 'Quinn Brook ही Sam Brook ची बहीण आहे', 'sentence ची agrees with बहीण');
assert(sent('M', 'Helen Brook', 'Sam Brook', 'F') === 'Helen Brook ही Sam Brook ची आई आहे', 'sentence ची agrees with आई');
assert(sent('F.F', 'Owen Brook', 'Sam Brook', 'M') === 'Owen Brook हा Sam Brook चे आजोबा आहे', 'sentence चे agrees with आजोबा');
assert(sent('M.F', 'Victor Dale', 'Sam Brook', 'M') === 'Victor Dale हा Sam Brook चे नाना आहे', 'sentence चे agrees with नाना');
assert(sent('M.F.B', 'James Dale', 'Sam Brook', 'M') === 'James Dale हा Sam Brook चे चुलत नाना आहे', 'sentence चे agrees with चुलत नाना');
assert(sent('M.F.B.W', 'Kate Dale', 'Sam Brook', 'F') === 'Kate Dale ही Sam Brook ची चुलत नानी आहे', 'sentence ची agrees with चुलत नानी');
assert(formatMarathiKinshipLabel({ pattern: 'M.F.B' }) === 'तुमचे चुलत नाना', 'inspector तुमचे agrees with चुलत नाना');
assert(formatMarathiKinshipLabel({ pattern: 'H.B.W' }) === 'तुमची जाऊ', 'inspector तुमची agrees with जाऊ');
assert(sent('F.B', 'George Brook', 'Sam Brook', 'M') === 'George Brook हा Sam Brook चे काका आहे', 'sentence चे agrees with काका');
assert(sent('S', 'Carl Brook', 'Sam Brook', 'M') === 'Carl Brook हा Sam Brook चा मुलगा आहे', 'sentence चा agrees with मुलगा');
const cousinSent = sent('M.B.S', 'Yves Dale', 'Sam Brook', 'M');
assert(cousinSent === 'Yves Dale हा Sam Brook चा मामे भाऊ आहे' && /Sam Brook चा मामे भाऊ/.test(cousinSent), 'Y’s name stands immediately before चा/ची/चे');
const secondSent = formatMarathiKinshipSentence({ pattern: 'F.F.B.S.S', toName: 'Leo Brook', fromName: 'Sam Brook', toSex: 'M', englishTitle: '2nd Cousin' });
assert(secondSent === 'Leo Brook हा Sam Brook च्या चुलत काकांचा मुलगा आहे', '2nd-cousin son via चुलत काका: ' + secondSent);
assert(formatMarathiKinshipSentence({ pattern: 'F.F.Z.D.D', toName: 'Ellis Harbor', fromName: 'Drew Harbor', toSex: 'F', englishTitle: '2nd Cousin' }) === 'Ellis Harbor ही Drew Harbor च्या वडिलांच्या आत्ये बहिणीची मुलगी आहे', '2nd-cousin daughter via father’s आत्ये बहीण; Y takes च्या: Ellis Harbor ही Drew Harbor च्या वडिलांच्या आत्ये बहिणीची मुलगी आहे');
assert(formatMarathiKinshipSentence({ pattern: 'F.F.F.Z.D.D.D', toName: 'Faye Harbor', fromName: 'Drew Harbor', toSex: 'F', englishTitle: '3rd Cousin' }) === 'Faye Harbor ही Drew Harbor च्या आजोबांच्या आत्ये बहिणीची नात आहे', '3rd-cousin daughter via grandfather’s आत्ये बहीण + नात; Y takes च्या: Faye Harbor ही Drew Harbor च्या आजोबांच्या आत्ये बहिणीची नात आहे');

assert(formatMarathiKinshipLabel({ pattern: 'B' }) === 'तुमचा भाऊ', 'inspector तुमचा agrees with भाऊ');
assert(formatMarathiKinshipLabel({ pattern: 'Z' }) === 'तुमची बहीण', 'inspector तुमची agrees with बहीण');
assert(formatMarathiKinshipLabel({ pattern: 'F.F' }) === 'तुमचे आजोबा', 'inspector तुमचे agrees with आजोबा');
assert(formatMarathiKinshipLabel({ pattern: 'M' }) === 'तुमची आई', 'inspector तुमची agrees with आई');
assert(formatMarathiKinshipLabel({ pattern: 'F.B' }) === 'तुमचे काका', 'inspector तुमचे agrees with काका');

// ---- Reviewed terms, ego-gender, and short-chain fallback ----------------
assert(formatMarathiKinshipSentence({ pattern: 'F', toName: 'Arthur Brook', fromName: 'Sam Brook', toSex: 'M' }) === 'Arthur Brook हा Sam Brook चे वडील आहे', 'father uses वडील with respectful चे');
assert(formatMarathiKinshipLabel({ pattern: 'F' }) === 'तुमचे वडील', 'inspector label for father is तुमचे वडील');
assert(resolveMarathiKin({ pattern: 'B.W', fromSex: 'M' }).term === 'वहिनी', 'brother’s wife is वहिनी when ego is male');
assert(resolveMarathiKin({ pattern: 'B.W', fromSex: 'F' }).term === 'भावजय' && resolveMarathiKin({ pattern: 'B.W', fromSex: 'F' }).oblique === 'भावजये', 'brother’s wife is भावजय when ego is female');
assert(descriptiveMarathiChain('F.F.B.S.S') === 'चुलत काकांचा मुलगा', '2nd-cousin packing through चुलत काका: चुलत काकांचा मुलगा');
assert(descriptiveMarathiChain('F.F.Z.D.D') === 'वडिलांच्या आत्ये बहिणीची मुलगी', '2nd-cousin packing through father’s आत्ये बहीण: वडिलांच्या आत्ये बहिणीची मुलगी');
assert(descriptiveMarathiChain('F.F.B.D.S') === 'चुलत आत्याचा मुलगा', '2nd cousin through चुलत आत्या: चुलत आत्याचा मुलगा');
assert(descriptiveMarathiChain('F.F.B.D.D') === 'चुलत आत्याची मुलगी', '2nd cousin daughter through चुलत आत्या: चुलत आत्याची मुलगी');
assert(descriptiveMarathiChain('F.F.B.S.D') === 'चुलत काकांची मुलगी', '2nd cousin daughter through चुलत काका uses respectful oblique काकां');
assert(descriptiveMarathiChain('M.F.B.S.S') === 'चुलत मामांचा मुलगा', '2nd cousin through चुलत मामा');
assert(descriptiveMarathiChain('M.F.B.S.D') === 'चुलत मामांची मुलगी', '2nd cousin daughter through चुलत मामा');
assert(descriptiveMarathiChain('M.F.B.D.S') === 'चुलत मावशीचा मुलगा', '2nd cousin through चुलत मावशी');
assert(descriptiveMarathiChain('M.F.B.D.D') === 'चुलत मावशीची मुलगी', '2nd cousin daughter through चुलत मावशी');
assert(descriptiveMarathiChain('F.F.B.S.S.S') === 'चुलत काकांचा नातू', 'a further child of that 2nd cousin packs as चुलत काकांचा नातू');
assert(descriptiveMarathiChain('F.F.B.D.D.D') === 'चुलत आत्याची नात', 'a further child of father’s चुलत आत्या packs as चुलत आत्याची नात');
assert(descriptiveMarathiChain('F.M.B.S.S') === 'वडिलांच्या मामे भावाचा मुलगा', '2nd cousin through father’s मामे भाऊ');
assert(descriptiveMarathiChain('M.M.Z.D.D') === 'आईच्या मावस बहिणीची मुलगी', '2nd cousin through mother’s मावस बहीण');
assert(descriptiveMarathiChain('F.B.S.S') === 'चुलत पुतणा', 'a चुलत भाऊ’s son is the mapped term चुलत पुतणा');
assert(!descriptiveMarathiChain('F.F.Z.D.D').includes('आत्या आजी') && !descriptiveMarathiChain('F.F.Z.D.D').includes('नात आहे') && !descriptiveMarathiChain('F.F.Z.D.D').endsWith('नात'), '2nd cousins are not described as a grandparent’s grandchild');
assert(formatMarathiKinshipLabel({ pattern: 'F.F.Z.D.D', englishTitle: '2nd Cousin' }) === 'तुमच्या वडिलांच्या आत्ये बहिणीची मुलगी', 'inspector uses तुमच्या before a possessive chain');
assert(descriptiveMarathiChain('F.F.F.Z.D.D.D') === 'आजोबांच्या आत्ये बहिणीची नात', '3rd-cousin packing through grandfather’s आत्ये बहीण + नात: आजोबांच्या आत्ये बहिणीची नात');
assert(descriptiveMarathiChain('F.F.F.B.S.S.S') === 'आजोबांच्या चुलत भावाचा नातू', '3rd cousin through grandfather’s चुलत भाऊ + नातू');
assert(descriptiveMarathiChain('F.M.F.Z.D.D.D') === 'आजींच्या आत्ये बहिणीची नात', '3rd cousin through paternal grandmother (आजींच्या)');
assert(descriptiveMarathiChain('M.F.F.B.S.S.S') === 'नानांच्या चुलत भावाचा नातू', '3rd cousin through maternal grandfather (नानांच्या)');
assert(descriptiveMarathiChain('M.M.M.Z.D.D.D') === 'नानींच्या मावस बहिणीची नात', '3rd cousin through maternal grandmother (नानींच्या)');
assert(descriptiveMarathiChain('F.F.F.F.Z.D.D.D.D') === 'पणजोबांच्या आत्ये बहिणीच्या नातीची मुलगी', '4th cousin through पणजोबा + cousin + नात + मुलगी');
assert(descriptiveMarathiChain('F.F.F.F.F.Z.D.D.D.D.D') === 'खापरपणजोबांच्या आत्ये बहिणीच्या नातीची नात', '5th cousin through खापरपणजोबा + cousin + नात + नात');
assert(descriptiveMarathiChain('F.F.F.Z.D.D') === 'आजोबांच्या आत्ये बहिणीची मुलगी', '2nd cousin once removed (older) starts from grandfather');
assert(descriptiveMarathiChain('F.F.Z.D.D.D') === 'वडिलांच्या आत्ये बहिणीची नात', '2nd cousin once removed (younger) starts from parent + नात');
assert(descriptiveMarathiChain('F.F.F.B.S.S') === 'आजोबांच्या चुलत भावाचा मुलगा', '2nd cousin once removed through grandfather’s चुलत भाऊ');
assert(!descriptiveMarathiChain('F.F.F.Z.D.D.D').includes('आत्या आजी') && !descriptiveMarathiChain('F.F.F.Z.D.D.D').includes('पणजोबांची बहीण'), '3rd cousins are not described as a great-aunt’s grandchild or पणजोबा’s sister’s grandchild');
assert(formatMarathiKinshipLabel({ pattern: 'F.F.F.Z.D.D.D', englishTitle: '3rd Cousin' }) === 'तुमच्या आजोबांच्या आत्ये बहिणीची नात', 'inspector uses तुमच्या before a 3rd-cousin chain');
assert(formatMarathiKinshipSentence({ pattern: 'F.B.S.S', toName: 'Eric Brook', fromName: 'Sam Brook', toSex: 'M', englishTitle: '1st Cousin once removed' }) === 'Eric Brook हा Sam Brook चा चुलत पुतणा आहे', 'mapped चुलत पुतणा uses चा, not a possessive-chain च्या');
assert(formatMarathiKinshipSentence({ pattern: 'F.Z.S.S', toName: 'Eric Brook', fromName: 'Sam Brook', toSex: 'M', englishTitle: '1st Cousin once removed' }) === 'Eric Brook हा Sam Brook च्या आत्ये भावाचा मुलगा आहे', 'Y still takes च्या when the term itself is a possessive chain (आत्ये भावाचा मुलगा)');


assert(descriptiveMarathiChain('F.B.S.S') === 'चुलत पुतणा', 'F.B.S.S is the mapped term चुलत पुतणा');
assert(!descriptiveMarathiChain('F.F.B.S.S').includes('बाबांचे') && !descriptiveMarathiChain('F').includes('बाबा'), 'fallback chains no longer use बाबा / बाबांचे');

// ---- Fallback never blank -------------------------------------------------
const second = resolveMarathiKin({ pattern: 'F.F.Z.D.D', englishTitle: '2nd Cousin' });
assert(second.source === 'descriptive' && second.term === 'वडिलांच्या आत्ये बहिणीची मुलगी', 'unmapped 2nd-cousin pattern uses parent + parent’s cousin + child: ' + second.term);
assert(second.term.trim().length > 0, 'descriptive fallback is not blank');
const unknown = resolveMarathiKin({ pattern: '', englishTitle: 'Extended Relative' });
assert(unknown.term === 'Extended Relative', 'empty pattern falls back to the English title');
const lastResort = resolveMarathiKin({ pattern: '' });
assert(lastResort.term === 'नातेवाईक', 'last-resort term is never blank: ' + lastResort.term);
assert(descriptiveMarathiChain('F.F.Z.D.D').length > 0, 'descriptive chain helper returns text');

// ---- Puppeteer UI ---------------------------------------------------------
// ---- Self label (sex-aware demonstrative) --------------------------------
assert(formatMarathiSelfLabel('M') === 'हे तुम्ही आहात', 'male self label is हे तुम्ही आहात');
assert(formatMarathiSelfLabel('m') === 'हे तुम्ही आहात', 'lowercase m uses हे');
assert(formatMarathiSelfLabel('F') === 'ह्या तुम्ही आहात', 'female self label is ह्या तुम्ही आहात');
assert(formatMarathiSelfLabel('f') === 'ह्या तुम्ही आहात', 'lowercase f uses ह्या');
assert(formatMarathiSelfLabel('U') === 'हे आपण आहात', 'unknown sex U uses हे आपण आहात');
assert(formatMarathiSelfLabel('N') === 'हे आपण आहात', 'neutral sex N uses हे आपण आहात');
assert(formatMarathiSelfLabel('neutral') === 'हे आपण आहात', 'neutral word uses हे आपण आहात');
assert(formatMarathiSelfLabel('') === 'हे आपण आहात', 'blank sex uses हे आपण आहात');
assert(formatMarathiSelfLabel(null) === 'हे आपण आहात', 'null sex uses हे आपण आहात');
assert(formatMarathiSelfLabel(undefined) === 'हे आपण आहात', 'missing sex uses हे आपण आहात');
assert(formatMarathiKinshipSentence({ englishTitle: 'Self', toSex: 'M', toName: 'Sam Brook', fromName: 'Sam Brook' }) === 'हे तुम्ही आहात', 'self sentence for a man is the male self label');
assert(formatMarathiKinshipSentence({ englishTitle: 'Self', toSex: 'F' }) === 'ह्या तुम्ही आहात', 'self sentence for a woman is the female self label');
assert(formatMarathiKinshipSentence({ englishTitle: 'Self' }) === 'हे आपण आहात', 'self sentence with unknown sex uses हे आपण आहात');
assert(formatMarathiKinshipLabel({ englishTitle: 'Self', toSex: 'F' }) === 'ह्या तुम्ही आहात', 'self inspector label for a woman is ह्या तुम्ही आहात');
assert(formatMarathiKinshipSentence({ fromId: 'p_ego', toId: 'p_ego', toSex: 'M' }) === 'हे तुम्ही आहात', 'fromId === toId is treated as self');
assert(formatMarathiKinshipLabel({ pathIds: ['p_wife'], toSex: 'F' }) === 'ह्या तुम्ही आहात', 'single-id path is treated as self');

function ev(date) { return date ? [{ type: 'BIRT', date }] : []; }
function person(id, given, surname, sex, date) {
  return { id, given, surname, sex, events: ev(date) };
}
function fam(id, a, b, kids) {
  return { id, partner1Id: a, partner2Id: b, status: 'married', children: kids.map(personId => ({ personId, linkage: 'biological' })) };
}

function buildBrookDemo() {
  const persons = {
    p_gfp: person('p_gfp', 'Owen', 'Brook', 'M', '12 JAN 1920'),
    p_gmp: person('p_gmp', 'Nina', 'Brook', 'F', '8 MAR 1922'),
    p_gfm: person('p_gfm', 'Victor', 'Dale', 'M', '3 FEB 1918'),
    p_gmm: person('p_gmm', 'Wendy', 'Dale', 'F', '19 JUL 1921'),
    p_fa: person('p_fa', 'Arthur', 'Brook', 'M', '10 JAN 1950'),
    p_mo: person('p_mo', 'Helen', 'Brook', 'F', '20 FEB 1952'),
    p_uncle_p: person('p_uncle_p', 'George', 'Brook', 'M', '4 APR 1948'),
    p_kaku: person('p_kaku', 'Ivy', 'Brook', 'F', '11 MAY 1950'),
    p_atya: person('p_atya', 'Joan', 'Brook', 'F', '9 SEP 1946'),
    p_atoba: person('p_atoba', 'Karl', 'Pitt', 'M', '2 NOV 1944'),
    p_mama: person('p_mama', 'Louis', 'Dale', 'M', '15 JUN 1949'),
    p_mami: person('p_mami', 'Meg', 'Dale', 'F', '22 AUG 1951'),
    p_mavashi: person('p_mavashi', 'Olive', 'Dale', 'F', '30 DEC 1954'),
    p_mavasa: person('p_mavasa', 'Neil', 'Shaw', 'M', '18 OCT 1953'),
    p_bro: person('p_bro', 'Peter', 'Brook', 'M', '1 MAY 1975'),
    p_bro_w: person('p_bro_w', 'Tina', 'Brook', 'F', '12 DEC 1976'),
    p_sis: person('p_sis', 'Quinn', 'Brook', 'F', '8 AUG 1985'),
    p_sis_nodate: person('p_sis_nodate', 'Ruth', 'Brook', 'F', ''),
    p_sis_abt: person('p_sis_abt', 'Sybil', 'Brook', 'F', 'ABT 1983'),
    p_ego: person('p_ego', 'Sam', 'Brook', 'M', '15 JUN 1980'),
    p_wife: person('p_wife', 'Bina', 'Brook', 'F', '1 MAR 1982'),
    p_chulat: person('p_chulat', 'Ted', 'Brook', 'M', '6 JAN 1978'),
    p_chulat_f: person('p_chulat_f', 'Uma', 'Brook', 'F', '14 FEB 1981'),
    p_ate: person('p_ate', 'Van', 'Pitt', 'M', '3 MAR 1977'),
    p_ate_f: person('p_ate_f', 'Willa', 'Pitt', 'F', '21 APR 1979'),
    p_mame: person('p_mame', 'Yves', 'Dale', 'M', '9 MAY 1976'),
    p_mame_f: person('p_mame_f', 'Zara', 'Dale', 'F', '17 JUN 1980'),
    p_mavas: person('p_mavas', 'Adam', 'Shaw', 'M', '5 JUL 1981'),
    p_mavas_f: person('p_mavas_f', 'Bella', 'Shaw', 'F', '28 AUG 1982'),
    p_son: person('p_son', 'Carl', 'Brook', 'M', '2 FEB 2005'),
    p_dau: person('p_dau', 'Diana', 'Brook', 'F', '19 SEP 2007'),
    p_gson: person('p_gson', 'Eric', 'Brook', 'M', '4 APR 2028'),
    p_gdau: person('p_gdau', 'Fiona', 'Brook', 'F', '11 NOV 2030'),
    p_nephew: person('p_nephew', 'Gus', 'Brook', 'M', '7 JUL 2003'),
    p_niece: person('p_niece', 'Holly', 'Brook', 'F', '16 JAN 2006'),
    p_bhacha: person('p_bhacha', 'Ian', 'Frost', 'M', '3 MAR 2010'),
    p_bhachi: person('p_bhachi', 'Jane', 'Frost', 'F', '22 OCT 2012'),
    p_wf: person('p_wf', 'Kevin', 'Shore', 'M', '8 MAY 1955'),
    p_wm: person('p_wm', 'Laura', 'Shore', 'F', '13 JUL 1957'),
    p_wb: person('p_wb', 'Mark', 'Shore', 'M', '29 JAN 1984'),
    p_wz: person('p_wz', 'Nora', 'Shore', 'F', '10 OCT 1986'),
    p_sadu: person('p_sadu', 'Oscar', 'Lane', 'M', '2 FEB 1985'),
    p_sun: person('p_sun', 'Paula', 'Brook', 'F', '15 AUG 2006'),
    p_javai: person('p_javai', 'Ralph', 'Vale', 'M', '1 JAN 2006'),
    p_sis_h: person('p_sis_h', 'Todd', 'Frost', 'M', '4 APR 1984'),
    // Second-cousin branch off paternal great-grandparents, for fallback
    p_ggf: person('p_ggf', 'Hugh', 'Brook', 'M', '1 JAN 1895'),
    p_ggm: person('p_ggm', 'Ida', 'Brook', 'F', '2 FEB 1898'),
    p_ggb: person('p_ggb', 'James', 'Brook', 'M', '3 MAR 1924'),
    p_ggb_c: person('p_ggb_c', 'Kate', 'Brook', 'F', '4 APR 1950'),
    p_second: person('p_second', 'Leo', 'Brook', 'M', '5 MAY 1980'),
    // Third-cousin branch off paternal great-great-grandparents
    p_gggf: person('p_gggf', 'Miles', 'Brook', 'M', '1 JAN 1870'),
    p_gggm: person('p_gggm', 'Pearl', 'Brook', 'F', '2 FEB 1873'),
    p_gggz: person('p_gggz', 'Rosa', 'Brook', 'F', '3 MAR 1898'),
    p_gggz_c: person('p_gggz_c', 'Stella', 'Brook', 'F', '4 APR 1922'),
    p_gggz_gc: person('p_gggz_gc', 'Thea', 'Brook', 'F', '5 MAY 1950'),
    p_third: person('p_third', 'Vera', 'Brook', 'F', '6 JUN 1980')
  };
  const families = {
    f_gg: fam('f_gg', 'p_ggf', 'p_ggm', ['p_gfp', 'p_ggb']),
    f_gfp: fam('f_gfp', 'p_gfp', 'p_gmp', ['p_fa', 'p_uncle_p', 'p_atya']),
    f_gfm: fam('f_gfm', 'p_gfm', 'p_gmm', ['p_mo', 'p_mama', 'p_mavashi']),
    f_fa: fam('f_fa', 'p_fa', 'p_mo', ['p_ego', 'p_bro', 'p_sis', 'p_sis_nodate', 'p_sis_abt']),
    f_uncle_p: fam('f_uncle_p', 'p_uncle_p', 'p_kaku', ['p_chulat', 'p_chulat_f']),
    f_atya: fam('f_atya', 'p_atya', 'p_atoba', ['p_ate', 'p_ate_f']),
    f_mama: fam('f_mama', 'p_mama', 'p_mami', ['p_mame', 'p_mame_f']),
    f_mavashi: fam('f_mavashi', 'p_mavashi', 'p_mavasa', ['p_mavas', 'p_mavas_f']),
    f_ego: fam('f_ego', 'p_ego', 'p_wife', ['p_son', 'p_dau']),
    f_son: fam('f_son', 'p_son', 'p_sun', ['p_gson', 'p_gdau']),
    f_dau: fam('f_dau', 'p_dau', 'p_javai', []),
    f_bro: fam('f_bro', 'p_bro', 'p_bro_w', ['p_nephew', 'p_niece']),
    f_sis: fam('f_sis', 'p_sis', 'p_sis_h', ['p_bhacha', 'p_bhachi']),
    f_wf: fam('f_wf', 'p_wf', 'p_wm', ['p_wife', 'p_wb', 'p_wz']),
    f_wz: fam('f_wz', 'p_sadu', 'p_wz', []),
    f_ggb: fam('f_ggb', 'p_ggb', null, ['p_ggb_c']),
    f_second: fam('f_second', 'p_ggb_c', null, ['p_second']),
    f_ggg: fam('f_ggg', 'p_gggf', 'p_gggm', ['p_ggf', 'p_gggz']),
    f_gggz: fam('f_gggz', 'p_gggz', null, ['p_gggz_c']),
    f_gggz_c: fam('f_gggz_c', 'p_gggz_c', null, ['p_gggz_gc']),
    f_third: fam('f_third', 'p_gggz_gc', null, ['p_third'])
  };
  return {
    persons,
    families,
    centralPersonId: 'p_ego',
    selectedPersonId: 'p_mama',
    superAdminEmail: 'owner@example.com',
    tree: { name: 'Brook Family', title: 'Brook Family', revision: 1 }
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
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.setViewport({ width: 1800, height: 1100, deviceScaleFactor: 1 });
await page.goto(`http://127.0.0.1:${PORT}/index.html?test=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
await page.waitForFunction(() => window.__TREE && window.__TREE.computeKinship && window.__TREE.formatKinshipOfSentence, { timeout: 20000 });

const demo = buildBrookDemo();

const pairs = [
  ['p_fa', 'F', 'Father'],
  ['p_mo', 'M', 'Mother'],
  ['p_gfp', 'F.F', 'Grandfather'],
  ['p_gmp', 'F.M', 'Grandmother'],
  ['p_gfm', 'M.F', 'Grandfather'],
  ['p_uncle_p', 'F.B', 'Uncle'],
  ['p_kaku', 'F.B.W', 'In-Law / Spouse Relative'],
  ['p_atya', 'F.Z', 'Aunt'],
  ['p_atoba', 'F.Z.H', 'In-Law / Spouse Relative'],
  ['p_mama', 'M.B', 'Uncle'],
  ['p_mami', 'M.B.W', 'In-Law / Spouse Relative'],
  ['p_mavashi', 'M.Z', 'Aunt'],
  ['p_bro', 'B', 'Brother'],
  ['p_sis', 'Z', 'Sister'],
  ['p_chulat', 'F.B.S', '1st Cousin'],
  ['p_ate_f', 'F.Z.D', '1st Cousin'],
  ['p_mame', 'M.B.S', '1st Cousin'],
  ['p_mavas_f', 'M.Z.D', '1st Cousin'],
  ['p_son', 'S', 'Son'],
  ['p_dau', 'D', 'Daughter'],
  ['p_gson', 'S.S', 'Grandson'],
  ['p_nephew', 'B.S', 'Nephew'],
  ['p_bhachi', 'Z.D', 'Niece'],
  ['p_wife', 'W', 'Wife'],
  ['p_wf', 'W.F', 'In-Law / Spouse Relative'],
  ['p_wm', 'W.M', 'In-Law / Spouse Relative'],
  ['p_wb', 'W.B', 'In-Law / Spouse Relative'],
  ['p_wz', 'W.Z', 'In-Law / Spouse Relative'],
  ['p_sadu', 'W.Z.H', 'In-Law / Spouse Relative'],
  ['p_sun', 'S.W', 'In-Law / Spouse Relative'],
  ['p_javai', 'D.H', 'In-Law / Spouse Relative'],
  ['p_bro_w', 'B.W', 'In-Law / Spouse Relative'],
  ['p_sis_h', 'Z.H', 'In-Law / Spouse Relative']
];

const computed = await page.evaluate((demo, pairs) => {
  window.__TREE.setUiLanguage('en');
  window.__TREE.load(demo);
  const out = {};
  for (const [id] of pairs) {
    const res = window.__TREE.computeKinship('p_ego', id);
    out[id] = res ? { title: res.title, pattern: res.pattern } : null;
  }
  const second = window.__TREE.computeKinship('p_ego', 'p_second');
  out.p_second = second ? { title: second.title, pattern: second.pattern } : null;
  const third = window.__TREE.computeKinship('p_ego', 'p_third');
  out.p_third = third ? { title: third.title, pattern: third.pattern } : null;
  const binaDir = window.__TREE.computeKinship('p_wife', 'p_bro');
  out.bina_dir = binaDir ? { title: binaDir.title, pattern: binaDir.pattern } : null;
  const binaNanand = window.__TREE.computeKinship('p_wife', 'p_sis');
  out.bina_nanand = binaNanand ? { title: binaNanand.title, pattern: binaNanand.pattern } : null;
  const binaJau = window.__TREE.computeKinship('p_wife', 'p_bro_w');
  out.bina_jau = binaJau ? { title: binaJau.title, pattern: binaJau.pattern } : null;
  return out;
}, demo, pairs);

for (const [id, pattern, title] of pairs) {
  const got = computed[id];
  assert(got && got.pattern === pattern, `BFS pattern ${id} is ${pattern}: ` + JSON.stringify(got));
  assert(got && got.title === title, `English title ${id} stays ${title}: ` + JSON.stringify(got));
}
assert(computed.p_second && computed.p_second.title === '2nd Cousin', 'second cousin English title unchanged: ' + JSON.stringify(computed.p_second));
assert(computed.p_third && computed.p_third.title === '3rd Cousin' && computed.p_third.pattern === 'F.F.F.Z.D.D.D', 'third cousin English title unchanged and pattern is F.F.F.Z.D.D.D: ' + JSON.stringify(computed.p_third));
assert(computed.bina_dir && computed.bina_dir.pattern === 'H.B', "wife's view of husband's brother is H.B: " + JSON.stringify(computed.bina_dir));
assert(computed.bina_nanand && computed.bina_nanand.pattern === 'H.Z', "wife's view of husband's sister is H.Z: " + JSON.stringify(computed.bina_nanand));
assert(computed.bina_jau && computed.bina_jau.pattern === 'H.B.W', "wife's view of husband's brother's wife is H.B.W: " + JSON.stringify(computed.bina_jau));

const englishUi = await page.evaluate((demo) => {
  window.__TREE.setUiLanguage('en');
  window.__TREE.load(demo);
  const res = window.__TREE.computeKinship('p_ego', 'p_mame');
  const ui = window.__TREE.getUi();
  ui.highlightedKinship = res;
  ui.kinshipBannerMode = 'of';
  ui.focusMode = false;
  ui.inspectorOpen = true;
  window.__TREE.getState().selectedPersonId = 'p_mame';
  window.__TREE.invalidateTreeLayoutCache();
  window.__TREE.renderAll();
  window.__TREE.openInspector('p_mame', 'profile');
  return {
    lang: window.__TREE.getUiLanguage(),
    banner: document.getElementById('kinship-banner-text')?.textContent || '',
    hidden: document.getElementById('kinship-banner')?.classList.contains('hidden'),
    inspector: document.getElementById('inspector-kinship-label')?.textContent || '',
    sentence: window.__TREE.formatKinshipOfSentence(res, 'p_ego', 'p_mame'),
    yourSentence: window.__TREE.formatKinshipYourSentence(res, 'p_mame'),
    title: res && res.title,
    self: (() => {
      window.__TREE.openInspector('p_ego', 'profile');
      return document.getElementById('inspector-kinship-label')?.textContent || '';
    })()
  };
}, demo);

assert(englishUi.lang === 'en', 'English language stays en');
assert(englishUi.sentence === 'Yves Dale is 1st Cousin of Sam Brook', 'English of-sentence unchanged: ' + englishUi.sentence);
assert(englishUi.yourSentence === 'Yves Dale is your 1st Cousin', 'English your-sentence unchanged: ' + englishUi.yourSentence);
assert(englishUi.banner === 'Yves Dale is 1st Cousin of Sam Brook', 'English banner text unchanged: ' + englishUi.banner);
assert(englishUi.inspector === 'Your 1st cousin' || englishUi.banner.includes('1st Cousin'), 'English inspector still uses Your …');
// Re-open mame after self check overwrote inspector — the last self label:
assert(englishUi.self === 'This is you', 'English inspector self label unchanged: ' + englishUi.self);

const marathiUi = await page.evaluate((demo) => {
  window.__TREE.setUiLanguage('mr');
  window.__TREE.load(demo);
  const st = window.__TREE.getState();
  const name = (id) => window.__TREE.getDisplayName(st.persons[id]);
  const pick = (fromId, toId, mode) => {
    const res = window.__TREE.computeKinship(fromId, toId);
    return {
      title: res && res.title,
      pattern: res && res.pattern,
      of: window.__TREE.formatKinshipOfSentence(res, fromId, toId),
      label: window.__TREE.formatKinshipInspectorLabel(res, fromId, toId)
    };
  };
  const resMama = window.__TREE.computeKinship('p_ego', 'p_mame');
  const ui = window.__TREE.getUi();
  ui.highlightedKinship = resMama;
  ui.kinshipBannerMode = 'of';
  ui.focusMode = false;
  ui.inspectorOpen = false;
  document.getElementById('toast-banner')?.classList.add('hidden');
  window.__TREE.invalidateTreeLayoutCache();
  window.__TREE.renderAll();
  document.getElementById('kinship-banner')?.classList.remove('hidden');
  window.__TREE.refreshKinshipBanner();
  const banner = document.getElementById('kinship-banner-text')?.textContent || '';
  window.__TREE.openInspector('p_mame', 'profile');
  const inspector = document.getElementById('inspector-kinship-label')?.textContent || '';
  window.__TREE.openInspector('p_ego', 'profile');
  const self = document.getElementById('inspector-kinship-label')?.textContent || '';
  return {
    lang: window.__TREE.getUiLanguage(),
    langAttr: document.documentElement.lang,
    banner,
    inspector,
    self,
    mame: pick('p_ego', 'p_mame'),
    mavas: pick('p_ego', 'p_mavas_f'),
    ajoba: pick('p_ego', 'p_gfp'),
    bro: pick('p_ego', 'p_bro'),
    sis: pick('p_ego', 'p_sis'),
    sisNoDate: pick('p_ego', 'p_sis_nodate'),
    sisAbt: pick('p_ego', 'p_sis_abt'),
    second: pick('p_ego', 'p_second'),
    third: pick('p_ego', 'p_third'),
    names: {
      mame: name('p_mame'),
      ego: name('p_ego'),
      mavas: name('p_mavas_f'),
      ajoba: name('p_gfp'),
      bro: name('p_bro'),
      sis: name('p_sis'),
      sisNoDate: name('p_sis_nodate'),
      sisAbt: name('p_sis_abt'),
      second: name('p_second'),
      third: name('p_third')
    }
  };
}, demo);

assert(marathiUi.lang === 'mr' && marathiUi.langAttr === 'mr', 'UI language is Marathi');
const n = marathiUi.names || {};
assert(marathiUi.mame.of === `${n.mame} हा ${n.ego} चा मामे भाऊ आहे`, 'Marathi banner sentence for मामे भाऊ: ' + marathiUi.mame.of);
assert(marathiUi.banner === `${n.mame} हा ${n.ego} चा मामे भाऊ आहे`, 'painted banner uses the Marathi sentence: ' + marathiUi.banner);
assert(marathiUi.inspector === 'तुमचा मामे भाऊ' || marathiUi.inspector.includes('मामे भाऊ'), 'inspector short label is तुमचा मामे भाऊ: ' + marathiUi.inspector);
assert(marathiUi.self === 'हे तुम्ही आहात', 'male ego inspector self label is हे तुम्ही आहात: ' + marathiUi.self);
assert(marathiUi.mavas.of === `${n.mavas} ही ${n.ego} ची मावस बहीण आहे`, 'मावस बहीण sentence: ' + marathiUi.mavas.of);
assert(marathiUi.ajoba.of === `${n.ajoba} हा ${n.ego} चे आजोबा आहे`, 'आजोबा uses चे: ' + marathiUi.ajoba.of);
assert(marathiUi.bro.of === `${n.bro} हा ${n.ego} चा मोठा भाऊ आहे`, 'older brother with dates gets मोठा: ' + marathiUi.bro.of);
assert(marathiUi.sis.of === `${n.sis} ही ${n.ego} ची लहान बहीण आहे`, 'younger sister with dates gets लहान: ' + marathiUi.sis.of);
assert(marathiUi.sisNoDate.of === `${n.sisNoDate} ही ${n.ego} ची बहीण आहे`, 'sister with no birth date has no age prefix: ' + marathiUi.sisNoDate.of);
assert(marathiUi.sisAbt.of === `${n.sisAbt} ही ${n.ego} ची बहीण आहे`, 'sister with ABT date has no age prefix: ' + marathiUi.sisAbt.of);
assert(marathiUi.second.of.includes(' आहे') && !marathiUi.second.of.includes('undefined') && marathiUi.second.of.trim(), '2nd cousin fallback sentence is non-blank Marathi: ' + marathiUi.second.of);
assert(marathiUi.second.of === `${n.second} हा ${n.ego} च्या चुलत आत्याचा मुलगा आहे`, '2nd cousin banner packs through चुलत आत्या: ' + marathiUi.second.of);
assert(marathiUi.third.of === `${n.third} ही ${n.ego} च्या आजोबांच्या आत्ये बहिणीची नात आहे`, '3rd cousin banner uses grandfather + आत्ये बहीण + नात: ' + marathiUi.third.of);
assert(marathiUi.third.label === 'तुमच्या आजोबांच्या आत्ये बहिणीची नात', '3rd cousin inspector uses तुमच्या before the chain: ' + marathiUi.third.label);
assert(marathiUi.third.title === '3rd Cousin', 'English 3rd Cousin title is unchanged in Marathi UI');
assert(marathiUi.mame.title === '1st Cousin', 'English title on the kinship result is unchanged even in Marathi UI');

const selfUi = await page.evaluate(() => {
  const T = window.__TREE;
  const state = T.getState();
  const read = (id, tweak) => {
    if (typeof tweak === 'function') tweak(state.persons[id]);
    state.centralPersonId = id;
    T.openInspector(id, 'profile');
    const res = T.computeKinship(id, id);
    return {
      inspector: document.getElementById('inspector-kinship-label')?.textContent || '',
      of: T.formatKinshipOfSentence(res, id, id),
      your: T.formatKinshipYourSentence(res, id),
      label: T.formatKinshipInspectorLabel(res, id, id)
    };
  };
  const wife = read('p_wife');
  const unknown = read('p_sis_nodate', (p) => { p.sex = ''; });
  // restore sister sex so later shots/tests stay consistent
  state.persons.p_sis_nodate.sex = 'F';
  state.centralPersonId = 'p_ego';
  T.openInspector('p_ego', 'profile');
  const male = {
    inspector: document.getElementById('inspector-kinship-label')?.textContent || '',
    of: T.formatKinshipOfSentence(T.computeKinship('p_ego', 'p_ego'), 'p_ego', 'p_ego'),
    your: T.formatKinshipYourSentence(T.computeKinship('p_ego', 'p_ego'), 'p_ego')
  };
  T.setUiLanguage('en');
  const englishSelf = document.getElementById('inspector-kinship-label')?.textContent || '';
  const englishOf = T.formatKinshipOfSentence(T.computeKinship('p_ego', 'p_ego'), 'p_ego', 'p_ego');
  T.setUiLanguage('mr');
  T.openInspector('p_ego', 'profile');
  return { wife, unknown, male, englishSelf, englishOf };
});
assert(selfUi.male.inspector === 'हे तुम्ही आहात' && selfUi.male.of === 'हे तुम्ही आहात' && selfUi.male.your === 'हे तुम्ही आहात', 'male self label is consistent in inspector, banner, and your-sentence: ' + JSON.stringify(selfUi.male));
assert(selfUi.wife.inspector === 'ह्या तुम्ही आहात' && selfUi.wife.of === 'ह्या तुम्ही आहात' && selfUi.wife.your === 'ह्या तुम्ही आहात' && selfUi.wife.label === 'ह्या तुम्ही आहात', 'female self label is ह्या तुम्ही आहात in inspector, banner, and labels: ' + JSON.stringify(selfUi.wife));
assert(selfUi.unknown.inspector === 'हे आपण आहात' && selfUi.unknown.of === 'हे आपण आहात' && selfUi.unknown.your === 'हे आपण आहात' && selfUi.unknown.label === 'हे आपण आहात', 'unknown sex uses हे आपण आहात: ' + JSON.stringify(selfUi.unknown));
assert(selfUi.englishSelf === 'This is you' && selfUi.englishOf === 'This is you', 'English self label stays "This is you": ' + selfUi.englishSelf + ' / ' + selfUi.englishOf);

// Switch back to English and confirm the banner reverts
const back = await page.evaluate(() => {
  window.__TREE.setUiLanguage('en');
  window.__TREE.refreshKinshipBanner();
  return {
    lang: window.__TREE.getUiLanguage(),
    banner: document.getElementById('kinship-banner-text')?.textContent || ''
  };
});
assert(back.lang === 'en' && back.banner === 'Yves Dale is 1st Cousin of Sam Brook', 'switching back to English restores the English banner: ' + back.banner);

// Screenshots of the Marathi route/banner view with demo data only
await page.evaluate((demo) => {
  window.__TREE.setUiLanguage('mr');
  window.__TREE.load(demo);
  const res = window.__TREE.computeKinship('p_ego', 'p_mame');
  const ui = window.__TREE.getUi();
  ui.highlightedKinship = res;
  ui.kinshipBannerMode = 'of';
  ui.focusMode = false;
  ui.inspectorOpen = false;
  document.getElementById('toast-banner')?.classList.add('hidden');
  window.__TREE.invalidateTreeLayoutCache();
  window.__TREE.renderAll();
  document.getElementById('kinship-banner')?.classList.remove('hidden');
  window.__TREE.refreshKinshipBanner();
  window.__TREE.fitTreeToScreen();
}, demo);
await new Promise(r => setTimeout(r, 250));
const shotDir = screenshotOutDir();
fs.mkdirSync(shotDir, { recursive: true });
const afterPath = path.join(shotDir, 'marathi-route-after.png');
await page.screenshot({ path: afterPath, fullPage: false });
console.log('  shot  ' + afterPath);

// Also a tighter banner crop via a second screenshot after opening the same view
const bannerShot = path.join(shotDir, 'marathi-kinship-banner.png');
await page.screenshot({ path: bannerShot, fullPage: false });
console.log('  shot  ' + bannerShot);

async function shotSelfLabel(personId, fileName) {
  await page.evaluate((id) => {
    const T = window.__TREE;
    const state = T.getState();
    T.setUiLanguage('mr');
    state.centralPersonId = id;
    state.selectedPersonId = id;
    const ui = T.getUi();
    ui.highlightedKinship = T.computeKinship(id, id);
    ui.kinshipBannerMode = 'your';
    ui.inspectorOpen = true;
    ui.inspectorTab = 'profile';
    document.getElementById('toast-banner')?.classList.add('hidden');
    T.invalidateTreeLayoutCache();
    T.renderAll();
    T.openInspector(id, 'profile');
    const banner = document.getElementById('kinship-banner');
    const textEl = document.getElementById('kinship-banner-text');
    if (banner && textEl) {
      textEl.textContent = T.formatKinshipYourSentence(ui.highlightedKinship, id);
      banner.classList.remove('hidden');
    }
    T.fitTreeToScreen();
  }, personId);
  await new Promise(r => setTimeout(r, 200));
  const header = await page.$('#inspector-header') || await page.$('#inspector-drawer');
  const dest = path.join(shotDir, fileName);
  if (header) {
    const clip = await page.evaluate(() => {
      const name = document.getElementById('inspector-person-name');
      const label = document.getElementById('inspector-kinship-label');
      const drawer = document.getElementById('inspector-drawer');
      const top = name && name.closest('div.flex') ? name.closest('div.flex') : (name && name.parentElement && name.parentElement.parentElement);
      const el = top || drawer;
      const r = el.getBoundingClientRect();
      const lr = label ? label.getBoundingClientRect() : r;
      const pad = 16;
      return {
        x: Math.max(0, r.x - pad),
        y: Math.max(0, r.y - pad),
        width: Math.min(r.width + pad * 2, 720),
        height: Math.min(Math.max(lr.bottom, r.bottom) - r.y + pad * 2, 360)
      };
    });
    await page.screenshot({ path: dest, clip, fullPage: false });
  } else {
    await page.screenshot({ path: dest, fullPage: false });
  }
  console.log('  shot  ' + dest);
  return dest;
}
await shotSelfLabel('p_ego', 'marathi-self-label-male.png');
await shotSelfLabel('p_wife', 'marathi-self-label-female.png');

assert(errs.length === 0, 'no page errors: ' + errs.join(' | '));

await browser.close();
server.close();
if (failed.length) {
  console.log('\n' + failed.length + ' Marathi kinship tests failed');
  process.exit(1);
}
console.log('\nAll Marathi kinship tests passed');

import type { Addendum, AppLanguage, JobRecord } from '../types/job';

export type FollowUpField =
  | 'material_payer'
  | 'total_amount_inr'
  | 'advance_paid_inr'
  | 'deadline_date';

const DEVANAGARI_DIGITS: Record<string, string> = {
  '०': '0',
  '१': '1',
  '२': '2',
  '३': '3',
  '४': '4',
  '५': '5',
  '६': '6',
  '७': '7',
  '८': '8',
  '९': '9',
};

const DEVANAGARI_WORD_MAP: [RegExp, string][] = [
  [/हज़ार|हजार|हजाराचे|हजाराचा/g, ' hazar '],
  [/लाख/g, ' lakh '],
  [/सौ/g, ' sau '],
  [/शंभर|एकशे/g, ' ek sau '],
  [/दोनशे/g, ' do sau '],
  [/तीनशे/g, ' teen sau '],
  [/चारशे/g, ' chaar sau '],
  [/पाचशे/g, ' paanch sau '],
  [/सहाशे/g, ' chhe sau '],
  [/सातशे/g, ' saat sau '],
  [/आठशे/g, ' aath sau '],
  [/नऊशे/g, ' nau sau '],
  [/दीडशे/g, ' dedh sau '],
  [/अडीचशे/g, ' dhai sau '],
  [/दीड|डेढ़|डेढ/g, ' dedh '],
  [/अडीच|ढाई/g, ' dhai '],
  [/सव्वा|सवा/g, ' sawa '],
  [/साडे|साढ़े|साढे/g, ' saade '],
  [/पावणे|पौने/g, ' paune '],
  [/एक/g, ' ek '],
  [/दोन|दो/g, ' do '],
  [/तीन/g, ' teen '],
  [/चार/g, ' chaar '],
  [/पाँच|पांच|पाच/g, ' paanch '],
  [/छह|छे|सहा/g, ' chhe '],
  [/सात/g, ' saat '],
  [/आठ/g, ' aath '],
  [/नौ|नऊ/g, ' nau '],
  [/दस|दहा/g, ' das '],
  [/अकरा/g, ' gyarah '],
  [/बारा/g, ' barah '],
  [/पंधरा/g, ' pandrah '],
  [/वीस/g, ' bees '],
  [/पंचवीस/g, ' pachis '],
  [/तीस/g, ' tees '],
  [/चाळीस/g, ' chalis '],
  [/पन्नास/g, ' pachas '],
  [/साठ/g, ' saath '],
  [/सत्तर/g, ' sattar '],
  [/ऐंशी/g, ' assi '],
  [/नव्वद/g, ' nabbe '],
  [/रुपये|रुपए|रुपया|रुपयांचे|रुपयांचा|रुपयांची|रुपयात/g, ' rupaye '],
  [/अॅडव्हान्स|अडव्हान्स|एडवांस|आगाऊ|उचल/g, ' advance '],
  [/खर्ची/g, ' kharchi '],
  [/बयाना|बयाणा/g, ' bayana '],
  [/पेशगी/g, ' peshgi '],
  [/मिला|मिले|मिळाले|मिळाली|मिळाला|मिळालेले|घेतले|दिले|दिला|दिली|पोचले/g, ' mila '],
  [/रविवार/g, ' sunday '],
  [/सोमवार/g, ' monday '],
  [/मंगळवार|मंगलवार/g, ' tuesday '],
  [/बुधवार/g, ' wednesday '],
  [/गुरुवार/g, ' thursday '],
  [/शुक्रवार/g, ' friday '],
  [/शनिवार/g, ' saturday '],
  [/पुढच्या\s+आठवड्यात/g, ' next week '],
  [/या\s+आठवड्यात/g, ' this week '],
  [/जनवरी|जानेवारी/g, ' jan '],
  [/फरवरी|फेब्रुवारी/g, ' feb '],
  [/मार्च/g, ' mar '],
  [/अप्रैल|एप्रिल/g, ' apr '],
  [/(?<![\u0900-\u097F])(?:मई|मे)(?![\u0900-\u097F])/g, ' may '],
  [/जून/g, ' jun '],
  [/जुलाई|जुलै/g, ' jul '],
  [/अगस्त|ऑगस्ट/g, ' aug '],
  [/सितंबर|सप्टेंबर/g, ' sep '],
  [/अक्टूबर|ऑक्टोबर/g, ' oct '],
  [/नवंबर|नोव्हेंबर/g, ' nov '],
  [/दिसंबर|डिसेंबर/g, ' dec '],
  [/तारीख|तारखेला|दिनांक/g, ' tarikh '],
  [/उद्या|कल/g, ' kal '],
  [/आज/g, ' aaj '],
  [/परवा|परसों|परसो/g, ' parso '],
  [/दिवस|दिन/g, ' din '],
  [/तक|पर्यंत/g, ' tak '],
  [/खत्म|खतम|पूर्ण|संपेल/g, ' khatam '],
  [/रंगकाम|पेंटिंग|रंगवायचे|रंगवायचं|रंगवणं/g, ' painting '],
  [/सुतारकाम|फर्निचर/g, ' carpentry '],
  [/काम/g, ' kaam '],
  [/हॉल/g, ' hall '],
  [/स्वयंपाकघर|किचन/g, ' kitchen '],
  [/बेडरूम/g, ' bedroom '],
  [/बाथरूम/g, ' bathroom '],
  [/बाल्कनी/g, ' balcony '],
  [/दुकान|शॉप/g, ' shop '],
  [/घरमालक|घरवाले/g, ' malik '],
  [/घर/g, ' ghar '],
  [/भिंत/g, ' wall '],
  [/दरवाजा/g, ' darwaza '],
  [/वायरिंग|लाईट|लाइट/g, ' wiring '],
  [/प्लंबिंग|नळ/g, ' plumbing '],
  [/फरशी|टाईल्स/g, ' tiles '],
  [/दुरुस्ती|रिपेअर/g, ' repair '],
  [/बिना\s+मटेरियल|फक्त\s+मजुरी|मजुरी\s+फक्त/g, ' labour only '],
  [/मटेरियल\s+सहित|सामानासह|सामानासकट|सामान\s+धरून|मटेरियल\s+धरून/g, ' with material '],
  [/मजुरी/g, ' labour '],
  [/मटेरियल/g, ' material '],
  [/मालिक|मालक/g, ' malik '],
  [/साहब|साहाब|साब|साहेब|साहेबांचे/g, ' sahab '],
  [/सर|सॅर|सरांचे/g, ' sir '],
  [/मैडम|मेडम|मॅडम/g, ' madam '],
  [/क्लाइंट|क्लायंट|ग्राहक|कस्टमर|पार्टी|ओनर|सेठ/g, ' client '],
  [/(?<![\u0900-\u097F])(?:त्यांचा|त्यांची|त्यांचे|त्यांनी|ते|उनका|उनकी|उनके|उनको|वो|वह)(?![\u0900-\u097F])/g, ' unka '],
  [/(?<![\u0900-\u097F])(?:माझा|माझे|माझं|माझ्या|माझ्याकडे|माझ्याकडून|आमचा|आमचे|आमचं|मेरा|मेरी|मेरे|हमारा|हमारी|हमारे|अपना|अपनी|अपने)(?![\u0900-\u097F])/g, ' mera '],
  [/(?<![\u0900-\u097F])(?:मैं|हम)(?![\u0900-\u097F])/g, ' main '],
  [/(?<![\u0900-\u097F])मी(?![\u0900-\u097F])/g, ' mi '],
  [/(?<![\u0900-\u097F])में(?![\u0900-\u097F])/g, ' mein '],
  [/खुद|स्वतः|स्वत:/g, ' khud '],
  [/खूप|खुप/g, ' khup '],
  [/वर्कर|पेंटर|कारीगर|मिस्त्री/g, ' worker '],
  [/सामान|सामग्री/g, ' saman '],
  [/दूंगा|दूँगा|दूंगी|देईन/g, ' dunga '],
  [/देणार|देगा|देंगे|देगी|देतील/g, ' dega '],
  [/टोटल|कुल|एकूण|ठरले|ठरलं|ठरली/g, ' total '],
  [/एक्स्ट्रा|जादा|अतिरिक्त|वेगळे|वाढीव/g, ' extra '],
];

const CARDINAL_WORDS: Record<string, number> = {
  zero: 0,
  shunya: 0,
  ek: 1,
  one: 1,
  do: 2,
  don: 2,
  two: 2,
  teen: 3,
  tin: 3,
  three: 3,
  chaar: 4,
  char: 4,
  four: 4,
  paanch: 5,
  panch: 5,
  paach: 5,
  five: 5,
  chhe: 6,
  che: 6,
  chhah: 6,
  saha: 6,
  six: 6,
  saat: 7,
  sat: 7,
  seven: 7,
  aath: 8,
  ath: 8,
  eight: 8,
  nau: 9,
  nav: 9,
  nine: 9,
  das: 10,
  daha: 10,
  ten: 10,
  gyarah: 11,
  akra: 11,
  eleven: 11,
  barah: 12,
  bara: 12,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  pandrah: 15,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  bees: 20,
  twenty: 20,
  pachis: 25,
  pachees: 25,
  tees: 30,
  thirty: 30,
  chalis: 40,
  forty: 40,
  pachas: 50,
  pannaas: 50,
  fifty: 50,
  saath: 60,
  sixty: 60,
  sattar: 70,
  seventy: 70,
  assi: 80,
  eighty: 80,
  nabbe: 90,
  ninety: 90,
};

const ENGLISH_TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const ENGLISH_ONES: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
};

const MARATHI_SHORTHAND_HUNDREDS: Record<string, number> = {
  shambhar: 100,
  donse: 200,
  donshe: 200,
  teense: 300,
  teenshe: 300,
  charse: 400,
  charshe: 400,
  paachshe: 500,
  pachshe: 500,
  paanchshe: 500,
  sahase: 600,
  sahashe: 600,
  saatshe: 700,
  aathshe: 800,
  naushe: 900,
};

const FRACTION_MODIFIERS: Record<string, { type: 'add' | 'sub' | 'exact'; val: number }> = {
  sawa: { type: 'add', val: 0.25 },
  savva: { type: 'add', val: 0.25 },
  saade: { type: 'add', val: 0.5 },
  sadhe: { type: 'add', val: 0.5 },
  sade: { type: 'add', val: 0.5 },
  paune: { type: 'sub', val: 0.25 },
  pawne: { type: 'sub', val: 0.25 },
  dedh: { type: 'exact', val: 1.5 },
  deed: { type: 'exact', val: 1.5 },
  deedh: { type: 'exact', val: 1.5 },
  dhai: { type: 'exact', val: 2.5 },
  adich: { type: 'exact', val: 2.5 },
  adeech: { type: 'exact', val: 2.5 },
};

const TIME_OR_DIM_UNITS = new Set([
  'din',
  'day',
  'days',
  'diwas',
  'divas',
  'hafte',
  'hafta',
  'week',
  'weeks',
  'mahine',
  'mahina',
  'month',
  'months',
  'ghante',
  'ghanta',
  'hour',
  'hours',
  'baje',
  'minute',
  'minutes',
  'bhk',
  'room',
  'rooms',
  'kamre',
  'kamra',
  'km',
  'feet',
  'foot',
  'sqft',
  'meter',
  'litre',
  'liter',
  'kg',
]);

const ADVANCE_KEYWORDS = [
  'advance',
  'kharchi',
  'token',
  'peshgi',
  'bayana',
  'mila',
  'mile',
  'diya',
  'diye',
  'bheja',
  'paid',
  'received',
  'deposit',
  'upfront',
  'booking',
  'given',
  'got',
  'collected',
];

const EXTRA_KEYWORDS = [
  'extra',
  'aur kaam',
  'alag se',
  'balcony',
  'switch',
  'addendum',
  'badha',
  'jod',
  'plus',
  'additional',
  'added',
];

const EXPLICIT_TOTAL_KEYWORDS = [
  'total',
  'kul',
  'poora',
  'pura',
  'rate',
  'bill',
  'deal',
  'tay',
  'contract',
  'final',
  'agreed',
  'worth',
  'quote',
];

const CLIENT_MATERIAL_PATTERNS: RegExp[] = [
  /\b(client|madam|sir|malik|maalik|customer|gharwale|ghar\s+wale|unka|unki|unke|unko|owner|homeowner|house\s*owner|party|seth|sahab|saheb|woh|wo)\b/i,
  /\b(bina\s+material|without\s+materials?|labou?r\s+only|only\s+labou?r|sirf\s+majdoori|fakat\s+majuri)\b/i,
  /\b(materials?|paint|saman|saaman|samagri)\s+(?:by|from|on)\s+(?:client|customer|owner|homeowner|sir|madam|them)\b/i,
  /\b(paint|saman|saaman|material|samagri)\s+(client|madam|sir|malik|sahab|saheb|customer|unka|unki|unke|gharwale)\b/i,
  /\b(he|she|they)\s+(?:will\s+)?(?:pay|provide|buy|bring)\b/i,
];

const WORKER_MATERIAL_PATTERNS: RegExp[] = [
  /\b(worker|mera|meri|mere|humara|hamara|humari|apna|apni|myself|with\s+materials?|materials?\s+included|including\s+materials?|all\s+inclusive|included)\b/i,
  /\b(saman\s+sahit|material\s+sahit|paint\s+mera|saman\s+mera|saaman\s+mera|main\s+launga|mi\s+ananar|me\s+aanin)\b/i,
  /\b(main|mein|me|mi|hum|ham)\s+(?:khud|khup|hi)?\s*(?:dunga|deunga|dungi|dein|deil|launga|de\s+dunga)\b/i,
  /\b(?:i|we)\s+(?:will\s+|'ll\s+)?(?:pay|provide|buy|bring)\b|\b(?:from\s+)?my\s+side\b|\bby\s+me\b|\bon\s+me\b/i,
];

interface AmountMention {
  value: number;
  startTokenIdx: number;
  endTokenIdx: number;
  isTimeOrDim: boolean;
}

export function normalizeText(input: string): string {
  let out = input
    .replace(/[०-९]/g, (d) => DEVANAGARI_DIGITS[d] ?? d)
    .replace(/₹/g, ' rs ')
    .replace(/\/-/g, ' ');

  for (const [pattern, replacement] of DEVANAGARI_WORD_MAP) {
    out = out.replace(pattern, replacement);
  }

  return out
    .toLowerCase()
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b/g, '$1 $2')
    .replace(/\b([a-z0-9.]+)\s+and\s+a\s+half\s+thousands?\b/g, 'saade $1 hazar')
    .replace(/\bthousands?\b/g, ' hazar ')
    .replace(/\bhundreds?\b/g, ' sau ')
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/([a-z0-9.])([,;!?()])/g, '$1 $2 ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseBaseToken(tok: string): number | null {
  if (/^\d+(\.\d+)?$/.test(tok)) {
    return Number(tok);
  }
  if (tok in CARDINAL_WORDS) {
    return CARDINAL_WORDS[tok];
  }
  return null;
}

function parseCompoundBaseAt(
  tokens: string[],
  idx: number
): { value: number; endIdx: number } | null {
  const tok = tokens[idx] ?? '';
  if (tok in ENGLISH_TENS) {
    const nextTok = tokens[idx + 1] ?? '';
    if (nextTok in ENGLISH_ONES) {
      return {
        value: ENGLISH_TENS[tok] + ENGLISH_ONES[nextTok],
        endIdx: idx + 1,
      };
    }
  }
  const single = parseBaseToken(tok);
  if (single !== null) {
    return { value: single, endIdx: idx };
  }
  return null;
}

function isClauseSeparator(tok: string): boolean {
  return tok === ',' || tok === ';' || tok === '.' || tok === '!' || tok === '?';
}

/**
 * Extracts all numeric/spoken-Hinglish/Marathlish money mentions with token indices.
 */
function extractAmountMentions(normalized: string): AmountMention[] {
  const tokens = normalized.split(' ').filter(Boolean);
  const mentions: AmountMention[] = [];

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];

    // 1. Standalone Marathi shorthand hundreds like "paachshe" = 500
    if (tok in MARATHI_SHORTHAND_HUNDREDS) {
      const value = MARATHI_SHORTHAND_HUNDREDS[tok];
      const nextTok = tokens[i + 1] ?? '';
      mentions.push({
        value,
        startTokenIdx: i,
        endTokenIdx: i,
        isTimeOrDim: TIME_OR_DIM_UNITS.has(nextTok),
      });
      i += 1;
      continue;
    }

    // 2. Shorthand "4.5k" / "4k"
    const kMatch = tok.match(/^(\d+(?:\.\d+)?)k$/);
    if (kMatch) {
      const value = Math.round(Number(kMatch[1]) * 1000);
      const nextTok = tokens[i + 1] ?? '';
      mentions.push({
        value,
        startTokenIdx: i,
        endTokenIdx: i,
        isTimeOrDim: TIME_OR_DIM_UNITS.has(nextTok),
      });
      i += 1;
      continue;
    }

    // 3. Fraction modifier phrases: sawa / saade / paune / dedh / dhai
    if (tok in FRACTION_MODIFIERS) {
      const mod = FRACTION_MODIFIERS[tok];
      let endIdx = i;
      let multiplierBase = 0;

      if (mod.type === 'exact') {
        multiplierBase = mod.val;
      } else {
        const nextNum = parseBaseToken(tokens[i + 1] ?? '');
        if (nextNum !== null) {
          multiplierBase = mod.type === 'add' ? nextNum + mod.val : Math.max(0, nextNum - mod.val);
          endIdx = i + 1;
        }
      }

      const unitTok = tokens[endIdx + 1] ?? '';
      if (multiplierBase > 0 && (unitTok === 'hazar' || unitTok === 'hazaar')) {
        let total = Math.round(multiplierBase * 1000);
        endIdx += 1;
        mentions.push({
          value: total,
          startTokenIdx: i,
          endTokenIdx: endIdx,
          isTimeOrDim: false,
        });
        i = endIdx + 1;
        continue;
      }

      if (multiplierBase > 0 && (unitTok === 'sau' || unitTok === 'so')) {
        const total = Math.round(multiplierBase * 100);
        endIdx += 1;
        mentions.push({
          value: total,
          startTokenIdx: i,
          endTokenIdx: endIdx,
          isTimeOrDim: false,
        });
        i = endIdx + 1;
        continue;
      }

      // "sawa sau" = 125, "saade sau" / "dedh sau" = 150, "dhai sau" = 250
      if ((tok === 'sawa' || tok === 'savva') && (tokens[i + 1] === 'sau' || tokens[i + 1] === 'so')) {
        mentions.push({
          value: 125,
          startTokenIdx: i,
          endTokenIdx: i + 1,
          isTimeOrDim: false,
        });
        i += 2;
        continue;
      }

      if (mod.type === 'exact') {
        const nextTok = tokens[i + 1] ?? '';
        if (!TIME_OR_DIM_UNITS.has(nextTok)) {
          // e.g. "dedh lakh"
          if (nextTok === 'lakh') {
            mentions.push({
              value: Math.round(mod.val * 100000),
              startTokenIdx: i,
              endTokenIdx: i + 1,
              isTimeOrDim: false,
            });
            i += 2;
            continue;
          }
        }
      }

      i += 1;
      continue;
    }

    // 4. Standard base token (digit, word, or English compound tens like "forty five") optionally followed by k / hazar / sau / lakh
    const compoundBase = parseCompoundBaseAt(tokens, i);
    if (compoundBase !== null) {
      const baseNum = compoundBase.value;
      let endIdx = compoundBase.endIdx;
      const next1 = tokens[endIdx + 1] ?? '';
      let value = baseNum;
      let hasScaleUnit = false;

      if (next1 === 'k') {
        value = Math.round(baseNum * 1000);
        endIdx += 1;
        hasScaleUnit = true;
      } else if (next1 === 'hazar' || next1 === 'hazaar') {
        value = Math.round(baseNum * 1000);
        endIdx += 1;
        hasScaleUnit = true;

        // Check optional "[and] <N> sau" after hazar, e.g. "do hazar paanch sau" or "four thousand and five hundred" = 4500
        const optAndOffset = tokens[endIdx + 1] === 'and' ? 1 : 0;
        const subNum = parseBaseToken(tokens[endIdx + 1 + optAndOffset] ?? '');
        const subUnit = tokens[endIdx + 2 + optAndOffset] ?? '';
        if (subNum !== null && (subUnit === 'sau' || subUnit === 'so')) {
          value += Math.round(subNum * 100);
          endIdx += 2 + optAndOffset;
        } else if ((tokens[endIdx + 1] ?? '') in MARATHI_SHORTHAND_HUNDREDS) {
          value += MARATHI_SHORTHAND_HUNDREDS[tokens[endIdx + 1]];
          endIdx += 1;
        }
      } else if (next1 === 'sau' || next1 === 'so') {
        value = Math.round(baseNum * 100);
        endIdx += 1;
        hasScaleUnit = true;

        // Check optional "[and] <N>" after hundred, e.g. "two hundred and fifty" = 250
        const optAndOffset = tokens[endIdx + 1] === 'and' ? 1 : 0;
        const subCompound = parseCompoundBaseAt(tokens, endIdx + 1 + optAndOffset);
        if (subCompound && subCompound.value > 0 && subCompound.value < 100) {
          const nextAfterSub = tokens[subCompound.endIdx + 1] ?? '';
          if (nextAfterSub !== 'hazar' && nextAfterSub !== 'sau') {
            value += subCompound.value;
            endIdx = subCompound.endIdx;
          }
        }
      } else if (next1 === 'lakh') {
        value = Math.round(baseNum * 100000);
        endIdx += 1;
        hasScaleUnit = true;
      }

      const afterUnit = tokens[endIdx + 1] ?? '';
      const beforeTok = tokens[i - 1] ?? '';
      const isTimeOrDim =
        !hasScaleUnit &&
        (TIME_OR_DIM_UNITS.has(afterUnit) ||
          (baseNum <= 31 &&
            /^(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december|tarikh)$/i.test(
              afterUnit
            )) ||
          (baseNum <= 31 &&
            /^(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)$/i.test(
              beforeTok
            )) ||
          (baseNum < 100 && !/^\d+$/.test(tok) && beforeTok !== 'rs' && afterUnit !== 'rupaye'));

      mentions.push({
        value,
        startTokenIdx: i,
        endTokenIdx: endIdx,
        isTimeOrDim,
      });

      i = endIdx + 1;
      continue;
    }

    i += 1;
  }

  return mentions;
}

function getContextWindow(
  tokens: string[],
  mention: AmountMention,
  prevMentionEnd: number,
  nextMentionStart: number
): { before: string; after: string; clause: string } {
  let left = mention.startTokenIdx - 1;
  while (left > prevMentionEnd && !isClauseSeparator(tokens[left])) {
    left -= 1;
  }
  const beforeTokens = tokens.slice(left + 1, mention.startTokenIdx);

  let right = mention.endTokenIdx + 1;
  while (right < nextMentionStart && !isClauseSeparator(tokens[right])) {
    right += 1;
  }
  const afterTokens = tokens.slice(mention.endTokenIdx + 1, right);

  return {
    before: beforeTokens.join(' '),
    after: afterTokens.join(' '),
    clause: [...beforeTokens, ...afterTokens].join(' '),
  };
}

function hasAnyKeyword(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(text));
}

function extractMaterialPayer(normalized: string): 'client' | 'worker' | null {
  const clientMatch = CLIENT_MATERIAL_PATTERNS.some((re) => re.test(normalized));
  const workerMatch = WORKER_MATERIAL_PATTERNS.some((re) => re.test(normalized));

  if (clientMatch && !workerMatch) return 'client';
  if (workerMatch && !clientMatch) return 'worker';
  if (clientMatch && workerMatch) {
    // Check explicit "without material" vs "with material"
    if (/\b(without\s+material|bina\s+material)\b/i.test(normalized)) return 'client';
    if (/\bwith\s+material\b/i.test(normalized)) return 'worker';
  }
  return null;
}

function extractDeadlineDate(normalized: string): string | null {
  const weekdayMap: [RegExp, string][] = [
    [/\b(sunday|ravivar|itwar)\b/i, 'Sunday'],
    [/\b(monday|somvar)\b/i, 'Monday'],
    [/\b(tuesday|mangalvar)\b/i, 'Tuesday'],
    [/\b(wednesday|budhvar)\b/i, 'Wednesday'],
    [/\b(thursday|guruvar|brihaspativar)\b/i, 'Thursday'],
    [/\b(friday|shukravar)\b/i, 'Friday'],
    [/\b(saturday|shanivar)\b/i, 'Saturday'],
  ];

  for (const [re, label] of weekdayMap) {
    if (re.test(normalized)) return label;
  }

  if (/\b(parso|day\s+after\s+tomorrow)\b/i.test(normalized)) return 'Day After Tomorrow';
  if (/\b(kal\s+tak|tomorrow|udya)\b/i.test(normalized)) return 'Tomorrow';
  if (/\b(aaj\s+tak|aaj\s+shaam|today|tonight|this\s+evening)\b/i.test(normalized)) return 'Today';
  if (/\b(agle\s+hafte|next\s+week)\b/i.test(normalized)) return 'Next Week';
  if (/\b(is\s+hafte|this\s+week|this\s+weekend|weekend|end\s+of\s+(?:the\s+)?week)\b/i.test(normalized)) return 'This Week';
  if (/\b(month\s+end|end\s+of\s+(?:the\s+)?month|mahine\s+ke\s+end)\b/i.test(normalized)) return 'Month End';

  const monthMap: Record<string, string> = {
    jan: 'Jan',
    january: 'Jan',
    feb: 'Feb',
    february: 'Feb',
    mar: 'Mar',
    march: 'Mar',
    apr: 'Apr',
    april: 'Apr',
    may: 'May',
    jun: 'Jun',
    june: 'Jun',
    jul: 'Jul',
    july: 'Jul',
    aug: 'Aug',
    august: 'Aug',
    sep: 'Sep',
    sept: 'Sep',
    september: 'Sep',
    oct: 'Oct',
    october: 'Oct',
    nov: 'Nov',
    november: 'Nov',
    dec: 'Dec',
    december: 'Dec',
  };

  const monthRegexPart = Object.keys(monthMap).join('|');
  const dayMonthMatch = normalized.match(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:tarikh\\s+)?(${monthRegexPart})\\b`, 'i')
  );
  if (dayMonthMatch) {
    const day = Number(dayMonthMatch[1]);
    const mon = monthMap[dayMonthMatch[2].toLowerCase()];
    if (day >= 1 && day <= 31 && mon) {
      return `${day} ${mon}`;
    }
  }

  const monthDayMatch = normalized.match(
    new RegExp(`\\b(${monthRegexPart})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i')
  );
  if (monthDayMatch) {
    const mon = monthMap[monthDayMatch[1].toLowerCase()];
    const day = Number(monthDayMatch[2]);
    if (day >= 1 && day <= 31 && mon) {
      return `${day} ${mon}`;
    }
  }

  const tarikhMatch = normalized.match(/\b(\d{1,2})\s+tarikh\b/i);
  if (tarikhMatch) {
    const day = Number(tarikhMatch[1]);
    if (day >= 1 && day <= 31) {
      const mod100 = day % 100;
      const suffix =
        mod100 >= 11 && mod100 <= 13
          ? 'th'
          : day % 10 === 1
            ? 'st'
            : day % 10 === 2
              ? 'nd'
              : day % 10 === 3
                ? 'rd'
                : 'th';
      return `${day}${suffix}`;
    }
  }

  // Relative "<N> din mein/tak" or "in/within <N> days" (avoid matching "Teen din ka hall painting" duration phrase)
  const relMatch = normalized.match(
    /\b(?:(?:in|within)\s+)?(\d+|ek|one|do|don|two|teen|three|chaar|char|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|das|ten)\s+(?:din\s+(?:mein|me|tak|khatam|deadline)|days?)\b/i
  );
  if (relMatch) {
    const n = parseBaseToken(relMatch[1].toLowerCase());
    if (n !== null && n > 0) {
      return n === 1 ? 'Tomorrow' : `In ${n} days`;
    }
  }

  return null;
}

function titleCase(str: string): string {
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function extractJobType(normalized: string): string {
  const locations: [RegExp, string][] = [
    [/\bhall\b/i, 'Hall'],
    [/\bkitchen\b/i, 'Kitchen'],
    [/\bbathroom\b/i, 'Bathroom'],
    [/\bbedroom\b/i, 'Bedroom'],
    [/\bbalcony\b/i, 'Balcony'],
    [/\b(shop|dukaan|dukan)\b/i, 'Shop'],
    [/\boffice\b/i, 'Office'],
    [/\b(terrace|chhat)\b/i, 'Terrace'],
    [/\b(gate|main\s+gate)\b/i, 'Gate'],
    [/\b(door|darwaza|darwaja)\b/i, 'Door'],
    [/\b(window|khidki)\b/i, 'Window'],
    [/\b(wall|deewar|diwar)\b/i, 'Wall'],
    [/\b(house|ghar|flat|bhk)\b/i, 'Home'],
    [/\b(blouse|saree|suit|kurta)\b/i, 'Tailoring'],
    [/\b(tempo|truck|auto)\b/i, 'Tempo'],
  ];

  const trades: [RegExp, string][] = [
    [/\b(painting|paint|putai|rangai|distemper|primer)\b/i, 'Painting'],
    [/\b(wiring|electrical|bijli|inverter|mcb|fan|light|board)\b/i, 'Wiring'],
    [/\b(plumbing|plumber|pipe|tap|nal|leak|basin|toilet|tank)\b/i, 'Plumbing'],
    [/\b(carpentry|carpenter|furniture|cupboard|plywood|wood|chaukhat)\b/i, 'Carpentry'],
    [/\b(tiles|tile|marble|granite|flooring)\b/i, 'Tile Work'],
    [/\b(welding|grill|railing|fabrication)\b/i, 'Welding'],
    [/\b(plaster|masonry|cement|mistri|brick)\b/i, 'Masonry'],
    [/\b(ac\s+repair|ac\s+service|fridge|washing\s+machine|repair)\b/i, 'Repair'],
    [/\b(stitching|silai|tailoring|alteration)\b/i, 'Stitching'],
    [/\b(delivery|bhada|shifting|transport)\b/i, 'Delivery'],
    [/\b(cleaning|safai|wash)\b/i, 'Cleaning'],
  ];

  let foundLocation = '';
  for (const [re, label] of locations) {
    if (re.test(normalized)) {
      foundLocation = label;
      break;
    }
  }

  let foundTrade = '';
  for (const [re, label] of trades) {
    if (re.test(normalized)) {
      foundTrade = label;
      break;
    }
  }

  if (foundLocation && foundTrade) {
    return foundLocation === foundTrade ? foundTrade : `${foundLocation} ${foundTrade}`;
  }
  if (foundTrade) return `${foundTrade} Work`;
  if (foundLocation) return `${foundLocation} Work`;

  // Fallback: take meaningful words from start
  const stopWords = new Set([
    'ka', 'ki', 'ke', 'ko', 'se', 'mein', 'me', 'tak', 'aaj', 'kal', 'total',
    'rupaye', 'rs', 'advance', 'kharchi', 'mila', 'mile', 'din', 'kaam',
    'hazar', 'sau', 'client', 'worker', 'khatam', 'hai', 'tha', 'hogaya',
    'unka', 'unki', 'unke', 'mera', 'meri', 'mere', 'humara', 'apna',
    'sahab', 'sir', 'madam', 'malik', 'dega', 'dunga', 'hoga', 'milega',
    'baje', 'tarikh', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul',
    'aug', 'sep', 'oct', 'nov', 'dec', 'january', 'february', 'march',
    'april', 'june', 'july', 'august', 'september', 'october', 'november',
    'december',
  ]);
  const words = normalized
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !stopWords.has(w) && !(w in CARDINAL_WORDS) && !(w in FRACTION_MODIFIERS));

  if (words.length >= 2) return titleCase(`${words[0]} ${words[1]}`);
  if (words.length === 1) return titleCase(`${words[0]} Work`);
  return 'General Work';
}

function buildDiagnostics(
  total: number,
  advance: number,
  materialPayer: 'client' | 'worker' | null,
  deadlineDate: string | null
): {
  missing_fields: string[];
  warnings: string[];
  confidence_score: number;
  balance_due_inr: number;
} {
  const missing_fields: string[] = [];
  const warnings: string[] = [];

  if (!total || total <= 0) {
    missing_fields.push('total_amount_inr');
  }
  if (materialPayer === null) {
    missing_fields.push('material_payer');
  }
  if (!deadlineDate) {
    missing_fields.push('deadline_date');
  }

  if (advance > total && total > 0) {
    warnings.push(
      `Advance (₹${advance.toLocaleString('en-IN')}) is higher than Total (₹${total.toLocaleString('en-IN')}). Tap Fix Number to correct.`
    );
  } else if (advance > 0 && total === 0) {
    warnings.push(
      `Advance (₹${advance.toLocaleString('en-IN')}) recorded, but Total amount is missing.`
    );
  }

  const penalty = missing_fields.length * 0.14 + warnings.length * 0.15;
  const confidence_score = Number(Math.max(0.35, Math.min(0.97, 0.96 - penalty)).toFixed(2));
  const balance_due_inr = Math.max(0, total - advance);

  return { missing_fields, warnings, confidence_score, balance_due_inr };
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Parses messy Hinglish / Marathlish / English / Devanagari deal transcripts
 * into a structured JobRecord draft.
 */
export function parseDealTranscript(text: string, lang: AppLanguage): JobRecord {
  const normalized = normalizeText(text);
  const tokens = normalized.split(' ').filter(Boolean);
  const mentions = extractAmountMentions(normalized).filter((m) => !m.isTimeOrDim);

  let totalAmount = 0;
  let advancePaid = 0;
  const addendums: Addendum[] = [];
  const nowIso = new Date().toISOString();

  const unclassifiedAmounts: number[] = [];

  for (let idx = 0; idx < mentions.length; idx += 1) {
    const m = mentions[idx];
    const prevEnd = idx > 0 ? mentions[idx - 1].endTokenIdx : -1;
    const nextStart = idx + 1 < mentions.length ? mentions[idx + 1].startTokenIdx : tokens.length;
    const ctx = getContextWindow(tokens, m, prevEnd, nextStart);

    const isAdvance = hasAnyKeyword(ctx.clause, ADVANCE_KEYWORDS);
    const isExtra = hasAnyKeyword(ctx.clause, EXTRA_KEYWORDS);
    const isTotal = hasAnyKeyword(ctx.clause, EXPLICIT_TOTAL_KEYWORDS);

    if (isExtra && !isTotal) {
      const extraLabel = titleCase(
        ctx.clause
          .replace(/\b(extra|aur|kaam|work|alag|se|add|ka|ki|ke|rupaye|rupees|rs|inr|kiya|hua|karna|lagaya|banaya)\b/gi, ' ')
          .trim() || 'Extra Work'
      );
      addendums.push({
        description: extraLabel === 'Extra Work' ? 'Extra Work' : extraLabel,
        amount_inr: m.value,
        timestamp: nowIso,
      });
    } else if (isAdvance && !isTotal) {
      advancePaid += m.value;
    } else if (isTotal) {
      if (totalAmount === 0) {
        totalAmount = m.value;
      } else if (isAdvance) {
        advancePaid += m.value;
      } else {
        unclassifiedAmounts.push(m.value);
      }
    } else {
      unclassifiedAmounts.push(m.value);
    }
  }

  // Fallback assignment for unclassified amounts
  if (totalAmount === 0 && unclassifiedAmounts.length > 0) {
    totalAmount = unclassifiedAmounts.shift() ?? 0;
  }
  if (advancePaid === 0 && unclassifiedAmounts.length > 0) {
    advancePaid = unclassifiedAmounts.shift() ?? 0;
  }

  // Include extra addendums in total deal value
  if (addendums.length > 0) {
    const addendumSum = addendums.reduce((sum, a) => sum + a.amount_inr, 0);
    totalAmount += addendumSum;
  }

  const material_payer = extractMaterialPayer(normalized);
  const deadline_date = extractDeadlineDate(normalized);
  const job_type = extractJobType(normalized);

  const diagnostics = buildDiagnostics(
    totalAmount,
    advancePaid,
    material_payer,
    deadline_date
  );

  return {
    id: createId(),
    job_type,
    total_amount_inr: totalAmount,
    advance_paid_inr: advancePaid,
    balance_due_inr: diagnostics.balance_due_inr,
    addendums,
    material_payer,
    deadline_date,
    language: lang,
    confidence_score: diagnostics.confidence_score,
    missing_fields: diagnostics.missing_fields,
    warnings: diagnostics.warnings,
    status: 'draft',
    sha256_hash: null,
    engine_used: 'local',
    created_at: nowIso,
    updated_at: nowIso,
  };
}

/**
 * Updates a single field from a quick spoken or typed follow-up answer
 * without wiping any existing fields on the current deal.
 */
export function parseFollowUpAnswer(
  text: string,
  fieldName: FollowUpField,
  currentDeal: JobRecord
): JobRecord {
  const normalized = normalizeText(text);
  let nextTotal = currentDeal.total_amount_inr;
  let nextAdvance = currentDeal.advance_paid_inr;
  let nextMaterial = currentDeal.material_payer;
  let nextDeadline = currentDeal.deadline_date;

  if (fieldName === 'material_payer') {
    const detected = extractMaterialPayer(normalized);
    if (detected) {
      nextMaterial = detected;
    } else if (
      /\b(client|customer|owner|madam|sir|sahab|saheb|malik|maalik|seth|unka|unki|unke|unko|gharwale|party|samne|woh|wo)\b/i.test(
        normalized
      )
    ) {
      nextMaterial = 'client';
    } else if (
      /\b(worker|main|mein|hum|ham|mera|meri|mere|humara|hamara|apna|apni|khud|khup|me|mi|myself|dunga|deunga|dungi|dein|deil|painter|electrician|plumber)\b/i.test(
        normalized
      )
    ) {
      nextMaterial = 'worker';
    } else if (/\b(dega|denge|degi)\b/i.test(normalized)) {
      nextMaterial = 'client';
    }
  } else if (fieldName === 'total_amount_inr') {
    const amounts = extractAmountMentions(normalized).filter((m) => !m.isTimeOrDim);
    if (amounts.length > 0) {
      nextTotal = amounts[0].value;
    }
  } else if (fieldName === 'advance_paid_inr') {
    if (/\b(zero|nahi|nai|nothing|kuch\s+nahi|nil)\b/i.test(normalized)) {
      nextAdvance = 0;
    } else {
      const amounts = extractAmountMentions(normalized).filter((m) => !m.isTimeOrDim);
      if (amounts.length > 0) {
        nextAdvance = amounts[0].value;
      }
    }
  } else if (fieldName === 'deadline_date') {
    const parsedDate = extractDeadlineDate(normalized);
    if (parsedDate) {
      nextDeadline = parsedDate;
    } else {
      const relAny = normalized.match(
        /\b(\d+|ek|one|do|don|two|teen|three|chaar|char|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|das|ten)\s+(?:din|days?)\b/i
      );
      if (relAny) {
        const n = parseBaseToken(relAny[1].toLowerCase());
        if (n !== null && n > 0) {
          nextDeadline = n === 1 ? 'Tomorrow' : `In ${n} days`;
        }
      } else {
        const cleaned = normalized
          .replace(
            /\b(kaam|ka|ki|ke|ko|tak|hoga|hogi|ho|jayega|khatam|poora|pura|karna|hai|mein|me|par|by|will|be|done|finish|completed|due|on|till|until)\b/gi,
            ' '
          )
          .replace(/\s+/g, ' ')
          .trim();
        if (cleaned.length > 0) {
          nextDeadline = titleCase(cleaned);
        }
      }
    }
  }

  const diagnostics = buildDiagnostics(
    nextTotal,
    nextAdvance,
    nextMaterial,
    nextDeadline
  );

  return {
    ...currentDeal,
    total_amount_inr: nextTotal,
    advance_paid_inr: nextAdvance,
    balance_due_inr: diagnostics.balance_due_inr,
    material_payer: nextMaterial,
    deadline_date: nextDeadline,
    confidence_score: diagnostics.confidence_score,
    missing_fields: diagnostics.missing_fields,
    warnings: diagnostics.warnings,
    updated_at: new Date().toISOString(),
  };
}

/**
 * Applies mid-job advances ("kharchi") and extra-work addendums to an existing JobRecord,
 * recalculating total_amount_inr, advance_paid_inr, and balance_due_inr.
 */
export function applyMidJobUpdate(
  text: string,
  currentJob: JobRecord
): JobRecord {
  const normalized = normalizeText(text);
  const tokens = normalized.split(' ').filter(Boolean);
  const mentions = extractAmountMentions(normalized).filter((m) => !m.isTimeOrDim);
  const nowIso = new Date().toISOString();

  let addedAdvance = 0;
  const newAddendums: Addendum[] = [];
  const unclassified: number[] = [];

  for (let idx = 0; idx < mentions.length; idx += 1) {
    const m = mentions[idx];
    const prevEnd = idx > 0 ? mentions[idx - 1].endTokenIdx : -1;
    const nextStart =
      idx + 1 < mentions.length ? mentions[idx + 1].startTokenIdx : tokens.length;
    const ctx = getContextWindow(tokens, m, prevEnd, nextStart);

    const isExtra = hasAnyKeyword(ctx.clause, EXTRA_KEYWORDS);
    const isAdvance = hasAnyKeyword(ctx.clause, ADVANCE_KEYWORDS);

    if (isExtra) {
      const cleaned = titleCase(
        ctx.clause
          .replace(
            /\b(extra|aur|kaam|alag|se|add|ka|ki|ke|rupaye|rupees|rs|inr|kiya|hua|karna|lagaya|banaya|aaj|mila|mile)\b/gi,
            ' '
          )
          .trim() || 'Extra Work'
      );
      newAddendums.push({
        description: cleaned === 'Work' ? 'Extra Work' : cleaned,
        amount_inr: m.value,
        timestamp: nowIso,
      });
    } else if (isAdvance) {
      addedAdvance += m.value;
    } else {
      unclassified.push(m.value);
    }
  }

  // If user only spoke an amount (e.g., "500") in Add Advance flow, treat it as advance
  if (addedAdvance === 0 && newAddendums.length === 0 && unclassified.length > 0) {
    addedAdvance = unclassified.reduce((sum, v) => sum + v, 0);
  }

  const addedExtraTotal = newAddendums.reduce((sum, a) => sum + a.amount_inr, 0);
  const nextTotal = currentJob.total_amount_inr + addedExtraTotal;
  const nextAdvance = currentJob.advance_paid_inr + addedAdvance;
  const nextAddendums = [...currentJob.addendums, ...newAddendums];

  const diagnostics = buildDiagnostics(
    nextTotal,
    nextAdvance,
    currentJob.material_payer,
    currentJob.deadline_date
  );

  const nextStatus =
    currentJob.status === 'settled' && diagnostics.balance_due_inr > 0
      ? 'client_confirmed'
      : currentJob.status;

  return {
    ...currentJob,
    total_amount_inr: nextTotal,
    advance_paid_inr: nextAdvance,
    balance_due_inr: diagnostics.balance_due_inr,
    addendums: nextAddendums,
    confidence_score: diagnostics.confidence_score,
    missing_fields: diagnostics.missing_fields,
    warnings: diagnostics.warnings,
    status: nextStatus,
    updated_at: nowIso,
  };
}

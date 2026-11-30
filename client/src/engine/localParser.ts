import {
  computeJobTotals,
  getBaseTotalInr,
  type Addendum,
  type AdvanceLogEntry,
  type AppLanguage,
  type JobRecord,
  type MaterialItem,
  type MaterialPayer,
} from '../types/job';
import { getWorkerProfile } from '../store/vaultDb';

export type FollowUpField =
  | 'material_payer'
  | 'total_amount_inr'
  | 'advance_paid_inr'
  | 'deadline_date'
  | 'customer_name';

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
  [/अकरा|ग्यारह/g, ' gyarah '],
  [/बारा|बारह/g, ' barah '],
  [/पंधरा|पंद्रह/g, ' pandrah '],
  [/वीस|बीस/g, ' bees '],
  [/पंचवीस|पच्चीस|पचीस/g, ' pachis '],
  [/तीस/g, ' tees '],
  [/चाळीस|चालीस/g, ' chalis '],
  [/पन्नास|पचास/g, ' pachas '],
  [/साठ/g, ' saath '],
  [/सत्तर/g, ' sattar '],
  [/ऐंशी|अस्सी/g, ' assi '],
  [/नव्वद|नब्बे/g, ' nabbe '],
  [/रुपये|रुपए|रुपया|रुपयांचे|रुपयांचा|रुपयांची|रुपयात|(?<![\u0900-\u097F])रु\.?(?![\u0900-\u097F])/g, ' rupaye '],
  [/एडवांस|एडवान्स|अॅडव्हान्स|अडव्हान्स|आगाऊ|उचल/g, ' advance '],
  [/खर्ची/g, ' kharchi '],
  [/बयाना|बयाणा/g, ' bayana '],
  [/पेशगी/g, ' peshgi '],
  [/टोकन/g, ' token '],
  [/मिला|मिले|मिळाले|मिळाली|मिळाला|मिळालेले|घेतले|दिले|दिला|दिली|पोचले|दिया|दिए/g, ' mila '],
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
  [/फरवरी|फरबरी|फेब्रुवारी/g, ' feb '],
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
  [/पेंट/g, ' paint '],
  [/सुतारकाम|फर्निचर/g, ' carpentry '],
  [/काम/g, ' kaam '],
  [/हॉल/g, ' hall '],
  [/स्वयंपाकघर|किचन/g, ' kitchen '],
  [/बेडरूम/g, ' bedroom '],
  [/बाथरूम/g, ' bathroom '],
  [/बाल्कनी|बालकनी/g, ' balcony '],
  [/दुकान|शॉप/g, ' shop '],
  [/घरमालक|घरवाले/g, ' malik '],
  [/घर/g, ' ghar '],
  [/वॉल|दीवार|भिंत/g, ' wall '],
  [/बाहर/g, ' bahar '],
  [/दरवाजा|दरवाज़ा/g, ' darwaza '],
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
  [/(?<![\u0900-\u097F])का(?![\u0900-\u097F])/g, ' ka '],
  [/(?<![\u0900-\u097F])की(?![\u0900-\u097F])/g, ' ki '],
  [/(?<![\u0900-\u097F])के(?![\u0900-\u097F])/g, ' ke '],
  [/(?<![\u0900-\u097F])से(?![\u0900-\u097F])/g, ' se '],
  [/खुद|स्वतः|स्वत:/g, ' khud '],
  [/खूप|खुप/g, ' khup '],
  [/वर्कर|पेंटर|कारीगर|मिस्त्री/g, ' worker '],
  [/सामान|सामन|सामग्री/g, ' saman '],
  [/दूंगा|दूँगा|दूंगी|देईन/g, ' dunga '],
  [/देणार|देगा|देंगे|देगी|देतील/g, ' dega '],
  [/टोटल|एकूण|ठरले|ठरलं|ठरली/g, ' total '],
  [/कुल/g, ' kul '],
  [/डील|ठेका/g, ' deal '],
  [/रेट|दर/g, ' rate '],
  [/बेस/g, ' base '],
  [/बिल/g, ' bill '],
  [/बाकी|बकाया|शिल्लक/g, ' baaki '],
  [/अतिरिक्त|एक्स्ट्रा|जादा|ज्यादा|वेगळे|वाढीव/g, ' extra '],
  [/ऐड|एड/g, ' add '],
  [/जोड़ो|जोड़|जोड|जोडून/g, ' jodo '],
  [/बढ़ाओ|बढ़ा|वाढव|वाढवा/g, ' badha '],
  [/अलग\s+से/g, ' alag se '],
  [/भी/g, ' bhi '],
  [/और/g, ' aur '],
  [/करने|करना/g, ' karne '],
  [/बोला|बोले|सांगितले|सांगितलं/g, ' bola '],
  [/करो/g, ' karo '],
  [/के\s+साथ/g, ' ke saath '],
  [/उन्होंने|इन्होंने|उसने/g, ' unhone '],
  [/इसलिए/g, ' isliye '],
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

const ADVANCE_CUES = new Set([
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
]);

const STRONG_TOTAL_CUES = new Set([
  'total',
  'kul',
  'deal',
  'rate',
  'base',
  'bill',
  'poora',
  'pura',
  'tay',
  'contract',
  'final',
  'agreed',
  'worth',
  'quote',
]);

const WEAK_TOTAL_CUES = new Set(['kaam', 'work']);

const BALANCE_CUES = new Set([
  'baaki',
  'baki',
  'bakaya',
  'balance',
  'pending',
  'remaining',
  'left',
  'dues',
]);

const EXTRA_SINGLE_CUES = new Set([
  'extra',
  'add',
  'jodo',
  'jod',
  'badha',
  'plus',
  'additional',
  'added',
  'addendum',
  'balcony',
  'switch',
  'darwaza',
  'darwaja',
  'bhi',
]);

const FILLER_CONNECTORS = new Set([
  'rupaye',
  'rupees',
  'rs',
  'inr',
  'ka',
  'ki',
  'ke',
  'ko',
  'se',
  'mein',
  'me',
  'for',
  'of',
  'on',
  'by',
  'hai',
  'tha',
  'hua',
  'karo',
]);

const KNOWN_MATERIAL_ITEM_PATTERN =
  /\b(asian\s*paints?|berger|nerolac|dulux|birla|jk\s*wall|putty|primer|distemper|emulsion|enamel|apex|tractor|thinner|turpentine|sandpaper|regmal|brush|roller|cement|sand|gitti|adhesive|grout|socket|mcb|conduit|elbow|tee|valve|washer|plywood|sunmica|fevicol|hinges|screws?|nails?)\b/i;

const CLIENT_MATERIAL_PATTERNS: RegExp[] = [
  /\b(client|madam|sir|malik|maalik|customer|gharwale|ghar\s+wale|unka|unki|unke|unko|owner|homeowner|house\s*owner|party|seth|sahab|saheb|saab)\b/i,
  /\b(bina\s+material|without\s+materials?|labou?r\s+only|only\s+labou?r|sirf\s+majdoori|fakat\s+majuri)\b/i,
  /\b(materials?|paint|saman|saaman|samagri)\s+(?:by|from|on)\s+(?:client|customer|owner|homeowner|sir|madam|them)\b/i,
  /\b(paint|saman|saaman|material|samagri)\s+(client|madam|sir|malik|sahab|saheb|saab|customer|unka|unki|unke|gharwale)\b/i,
  /\b(he|she|they)\s+(?:will\s+)?(?:pay|provide|buy|bring)\b/i,
];

const WORKER_REIMBURSED_PATTERNS: RegExp[] = [
  /\b(alag\s+se\s+(?:saman|material)|saman\s+(?:ka\s+)?bill|material\s+bill|materials?\s+reimburs|reimburs\w*|bill\s+alag|saman\s+extra|material\s+extra)\b/i,
];

const WORKER_MATERIAL_PATTERNS: RegExp[] = [
  /\b(worker|mera|meri|mere|humara|hamara|humari|apna|apni|myself|with\s+materials?|materials?\s+included|including\s+materials?|all\s+inclusive|included)\b/i,
  /\b(saman\s+sahit|material\s+sahit|paint\s+mera|saman\s+mera|saaman\s+mera|main\s+launga|mi\s+ananar|me\s+aanin)\b/i,
  /\b(main|mein|me|mi|hum|ham)\s+(?:khud|khup|hi)?\s*(?:dunga|deunga|dungi|dein|deil|launga|de\s+dunga)\b/i,
  /\b(?:i|we)\s+(?:will\s+|'ll\s+)?(?:pay|provide|buy|bring)\b|\b(?:from\s+)?my\s+side\b|\bby\s+me\b|\bon\s+me\b/i,
];

const NON_CUSTOMER_WORDS = new Set([
  'sir', 'madam', 'mam', 'malik', 'maalik', 'client', 'customer', 'owner', 'homeowner',
  'party', 'worker', 'painter', 'plumber', 'electrician', 'carpenter', 'mistri', 'seth',
  'sahab', 'saheb', 'saman', 'saaman', 'material', 'materials', 'paint', 'painting',
  'kaam', 'work', 'hall', 'wall', 'kitchen', 'bathroom', 'bedroom', 'balcony', 'shop',
  'room', 'darwaza', 'darwaja', 'door', 'gate', 'ghar', 'house', 'flat', 'office',
  'total', 'kul', 'advance', 'kharchi', 'token', 'peshgi', 'bayana', 'balance', 'baaki',
  'pays', 'pay', 'will', 'dega', 'denga', 'denge', 'degi', 'dunga', 'mila', 'mile',
  'ka', 'ki', 'ke', 'ko', 'se', 'ne', 'mein', 'me', 'hai', 'tha', 'ho', 'mera', 'tera',
  'unka', 'unki', 'unke', 'uska', 'aaj', 'kal', 'today', 'tomorrow', 'sunday', 'monday',
  'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'rupaye', 'rupees', 'rs',
  'din', 'day', 'days', 'divas', 'hafta', 'hafte', 'week', 'weeks', 'mahina', 'mahine',
  'month', 'months', 'saal', 'year', 'ghanta', 'ghante', 'hour', 'hours', 'subah', 'sham',
  'raat', 'dophar', 'morning', 'evening', 'night', 'upar', 'neeche', 'niche', 'andar',
  'bahar', 'aage', 'piche', 'peeche', 'samne', 'front', 'back', 'main', 'first', 'second',
  'third', 'ground', 'top', 'extra', 'add', 'alag', 'aur', 'and', 'with', 'without',
  'new', 'old', 'naya', 'purana', 'full', 'half', 'pura', 'poora', 'aadha', 'sawa',
  'saade', 'dedh', 'ek', 'do', 'teen', 'chaar', 'char', 'paanch', 'panch', 'chhe', 'saat',
  'aath', 'nau', 'das', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight',
  'nine', 'ten', 'hazar', 'hazaar', 'sau', 'lakh', 'plumbing', 'wiring', 'repair', 'fitting',
  'my', 'your', 'his', 'her', 'our', 'their', 'the', 'this', 'that', 'these', 'those', 'at',
  'for', 'in', 'on', 'of', 'is', 'was', 'got', 'big', 'small', 'near', 'full', 'entire',
  'whole', 'home', 'site', 'villa', 'bungalow', 'kothi', 'nice', 'good', 'clean', 'white',
  'rented', 'own', 'private', 'complete', 'build', 'building',
  'सामान', 'सामन', 'पेंट', 'पेंटिंग', 'काम', 'कुल', 'एडवांस', 'खर्ची', 'सर', 'मैडम',
  'साहब', 'मालिक', 'क्लाइंट', 'ग्राहक', 'त्यांचे', 'मेरा', 'हमारा', 'माझं', 'देंगे',
  'दिन', 'दिवस', 'महीना', 'हफ्ता', 'साल', 'ऊपर', 'नीचे', 'बाहर', 'अंदर', 'सामने',
]);

const MONTH_MAP: Record<string, string> = {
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

const MAX_DAYS_IN_MONTH: Record<string, number> = {
  Jan: 31,
  Feb: 29,
  Mar: 31,
  Apr: 30,
  May: 31,
  Jun: 30,
  Jul: 31,
  Aug: 31,
  Sep: 30,
  Oct: 31,
  Nov: 30,
  Dec: 31,
};

interface AmountMention {
  value: number;
  startTokenIdx: number;
  endTokenIdx: number;
  isTimeOrDim: boolean;
}

type MentionRole = 'advance' | 'total_strong' | 'total_weak' | 'extra' | 'balance' | 'material' | 'unclassified';

interface DateExtractionResult {
  date: string | null;
  warning: string | null;
  attemptedInvalid: boolean;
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
    .replace(/\b(?:rs\.?|inr)\s*(?=\d)/g, ' rs ')
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b/g, '$1 $2')
    .replace(/\b([a-z0-9.]+)\s+and\s+a\s+half\s+thousands?\b/g, 'saade $1 hazar')
    .replace(/\bthousands?\b/g, ' hazar ')
    .replace(/\bhundreds?\b/g, ' sau ')
    .replace(/(\d),(\d)/g, '$1$2')
    .replace(/\b(\d{1,2})(?:,\s*|\s+)(\d{2})(?:,\s*|\s+)(000)\b/g, '$1$2$3')
    .replace(/\b(\d{1,3})(?:,\s*|\s+)(000)\b/g, '$1$2')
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

function isMonthOrTarikhToken(tok: string): boolean {
  return /^(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december|tarikh)$/i.test(
    tok
  );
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
        const total = Math.round(multiplierBase * 1000);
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
        if (!TIME_OR_DIM_UNITS.has(nextTok) && nextTok === 'lakh') {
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

      i += 1;
      continue;
    }

    // 4. Standard base token (digit, word, or English compound tens) optionally followed by k / hazar / sau / lakh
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
      const after2 = tokens[endIdx + 2] ?? '';
      const isDateToken =
        !hasScaleUnit &&
        baseNum <= 99 &&
        (isMonthOrTarikhToken(afterUnit) ||
          (afterUnit === 'tarikh' && isMonthOrTarikhToken(after2)) ||
          isMonthOrTarikhToken(beforeTok));

      const isTimeOrDim =
        !hasScaleUnit &&
        (TIME_OR_DIM_UNITS.has(afterUnit) ||
          isDateToken ||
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

function getEffectiveRightSteps(tokens: string[], startIdx: number, targetIdx: number): number {
  let steps = 0;
  for (let k = startIdx; k <= targetIdx; k += 1) {
    if (!FILLER_CONNECTORS.has(tokens[k])) steps += 1;
  }
  return Math.max(1, steps);
}

function getEffectiveLeftSteps(tokens: string[], targetIdx: number, endIdx: number): number {
  let steps = 0;
  for (let k = endIdx; k >= targetIdx; k -= 1) {
    if (!FILLER_CONNECTORS.has(tokens[k])) steps += 1;
  }
  return Math.max(1, steps);
}

function hasStrongCueInTokens(toks: string[]): boolean {
  for (let i = 0; i < toks.length; i += 1) {
    const t = toks[i];
    if (
      ADVANCE_CUES.has(t) ||
      STRONG_TOTAL_CUES.has(t) ||
      EXTRA_SINGLE_CUES.has(t) ||
      BALANCE_CUES.has(t)
    ) {
      return true;
    }
    const pair = i + 1 < toks.length ? `${t} ${toks[i + 1]}` : '';
    if (
      pair === 'aur kaam' ||
      pair === 'alag se' ||
      pair === 'aur add' ||
      pair === 'aur jodo' ||
      pair === 'paint karne'
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Computes owned left and right token slices for each mention so unpunctuated clauses
 * like "5000 एडवांस 25000 का कुल काम" or "total 25000 advance 5000" bind each keyword
 * strictly to its closest owner mention rather than leaking across numbers.
 */
function buildOwnedMentionWindows(
  tokens: string[],
  mentions: AmountMention[]
): { leftTokens: string[]; rightTokens: string[]; allTokens: string[] }[] {
  const leftSlices: string[][] = mentions.map(() => []);
  const rightSlices: string[][] = mentions.map(() => []);

  if (mentions.length === 0) return [];

  // Outer edges (before first mention, after last mention)
  {
    const first = mentions[0];
    let leftStart = first.startTokenIdx - 1;
    while (leftStart >= 0 && !isClauseSeparator(tokens[leftStart])) {
      leftStart -= 1;
    }
    leftSlices[0] = tokens.slice(leftStart + 1, first.startTokenIdx);
  }

  {
    const last = mentions[mentions.length - 1];
    let rightEnd = last.endTokenIdx + 1;
    while (rightEnd < tokens.length && !isClauseSeparator(tokens[rightEnd])) {
      rightEnd += 1;
    }
    rightSlices[mentions.length - 1] = tokens.slice(last.endTokenIdx + 1, rightEnd);
  }

  // Gaps between adjacent mentions m[i] and m[i+1]
  for (let i = 0; i < mentions.length - 1; i += 1) {
    const curr = mentions[i];
    const next = mentions[i + 1];
    const gapStart = curr.endTokenIdx + 1;
    const gapEnd = next.startTokenIdx;

    if (gapStart >= gapEnd) continue;

    // If there is punctuation in the gap, split strictly on the first separator
    let sepIdx = -1;
    for (let k = gapStart; k < gapEnd; k += 1) {
      if (isClauseSeparator(tokens[k])) {
        sepIdx = k;
        break;
      }
    }

    if (sepIdx !== -1) {
      rightSlices[i] = tokens.slice(gapStart, sepIdx);
      let lastSepIdx = sepIdx;
      for (let k = gapEnd - 1; k > sepIdx; k -= 1) {
        if (isClauseSeparator(tokens[k])) {
          lastSepIdx = k;
          break;
        }
      }
      leftSlices[i + 1] = tokens.slice(lastSepIdx + 1, gapEnd);
      continue;
    }

    // No punctuation between curr and next: inspect next's own right side and curr's left side
    let nextRightEnd = next.endTokenIdx + 1;
    const hardRightLimit =
      i + 2 < mentions.length ? mentions[i + 2].startTokenIdx : tokens.length;
    while (nextRightEnd < hardRightLimit && !isClauseSeparator(tokens[nextRightEnd])) {
      nextRightEnd += 1;
    }
    const nextRightPreview = tokens.slice(next.endTokenIdx + 1, nextRightEnd);
    const currLeftHasRole = hasStrongCueInTokens(leftSlices[i]);
    const nextRightHasRole = hasStrongCueInTokens(nextRightPreview);

    const getCueFamily = (tok: string): string | null => {
      if (ADVANCE_CUES.has(tok)) return 'advance';
      if (STRONG_TOTAL_CUES.has(tok)) return 'total';
      if (BALANCE_CUES.has(tok)) return 'balance';
      if (EXTRA_SINGLE_CUES.has(tok)) return 'extra';
      return null;
    };

    for (let k = gapStart; k < gapEnd; k += 1) {
      const tok = tokens[k];
      if (FILLER_CONNECTORS.has(tok)) {
        // Keep connector near its adjacent side
        if (k - gapStart <= gapEnd - 1 - k) {
          rightSlices[i].push(tok);
        } else {
          leftSlices[i + 1].push(tok);
        }
        continue;
      }

      const dCurr = getEffectiveRightSteps(tokens, gapStart, k);
      const dNext = getEffectiveLeftSteps(tokens, k, gapEnd - 1);

      const tokFamily = getCueFamily(tok);
      const existingRightFamilies = new Set(
        rightSlices[i].map(getCueFamily).filter((f): f is string => Boolean(f))
      );

      // If curr already claimed a role cue (e.g. "5000 advance") and a different role cue
      // immediately introduces next (e.g. "total 25000"), bind that prefix to next.
      if (
        !nextRightHasRole &&
        dNext <= 2 &&
        tokFamily &&
        existingRightFamilies.size > 0 &&
        !existingRightFamilies.has(tokFamily)
      ) {
        leftSlices[i + 1].push(...tokens.slice(k, gapEnd));
        break;
      }

      if (currLeftHasRole && !nextRightHasRole) {
        leftSlices[i + 1].push(tok);
      } else if (dCurr <= 2 && (!currLeftHasRole || nextRightHasRole)) {
        rightSlices[i].push(tok);
      } else if (dCurr <= dNext) {
        rightSlices[i].push(tok);
      } else {
        leftSlices[i + 1].push(tok);
      }
    }
  }

  return mentions.map((_, i) => ({
    leftTokens: leftSlices[i],
    rightTokens: rightSlices[i],
    allTokens: [...leftSlices[i], ...rightSlices[i]],
  }));
}

function classifyMentionWindow(
  win: { leftTokens: string[]; rightTokens: string[]; allTokens: string[] }
): { role: MentionRole; labelText: string } {
  const joinedAll = win.allTokens.join(' ');
  const isMaterialItem = KNOWN_MATERIAL_ITEM_PATTERN.test(joinedAll);

  // Score each role by token presence and right-side (postpositional) specificity
  const checkRole = (toks: string[]): {
    hasAdvance: boolean;
    hasStrongTotal: boolean;
    hasWeakTotal: boolean;
    hasExtra: boolean;
    hasBalance: boolean;
  } => {
    const joined = toks.join(' ');
    const hasAurAdvance = /\baur\s+(?:advance|kharchi|token|peshgi|bayana|mila|paid|diya)\b/i.test(joined);
    const hasExtraPhrase =
      /\b(aur\s+kaam|alag\s+se|aur\s+add|aur\s+jodo|aur\s+extra|paint\s+karne|karne\s+bola)\b/i.test(
        joined
      );
    const hasAdvance = toks.some((t) => ADVANCE_CUES.has(t));
    const hasStrongTotal = toks.some((t) => STRONG_TOTAL_CUES.has(t));
    const hasWeakTotal = toks.some((t) => WEAK_TOTAL_CUES.has(t));
    const hasExtraSingle = toks.some((t) => EXTRA_SINGLE_CUES.has(t));
    const hasBalance = toks.some((t) => BALANCE_CUES.has(t));

    return {
      hasAdvance: hasAdvance || hasAurAdvance,
      hasStrongTotal,
      hasWeakTotal,
      hasExtra: hasExtraPhrase || (hasExtraSingle && !hasAurAdvance),
      hasBalance,
    };
  };

  const right = checkRole(win.rightTokens);
  const overall = checkRole(win.allTokens);

  // 1. Extra work addendum cue takes priority over generic cues when explicitly present
  if (right.hasExtra || (overall.hasExtra && !right.hasAdvance && !right.hasStrongTotal)) {
    return { role: 'extra', labelText: joinedAll };
  }

  // 2. Balance cue ("20000 baaki hai") must NEVER pollute advance or total
  if (right.hasBalance || (overall.hasBalance && !overall.hasAdvance && !overall.hasStrongTotal)) {
    return { role: 'balance', labelText: joinedAll };
  }

  // 3. Explicit material line item ("Asian Paints 3500, Putty 800")
  if (isMaterialItem && !overall.hasAdvance && !overall.hasStrongTotal && !overall.hasExtra) {
    return { role: 'material', labelText: joinedAll };
  }

  // 4. Advance cue beats weak "kaam" (e.g., "painting ka kaam 5000 advance")
  if (right.hasAdvance && !right.hasStrongTotal) {
    return { role: 'advance', labelText: joinedAll };
  }
  if (right.hasStrongTotal) {
    return { role: 'total_strong', labelText: joinedAll };
  }
  if (overall.hasAdvance && !overall.hasStrongTotal) {
    return { role: 'advance', labelText: joinedAll };
  }
  if (overall.hasStrongTotal) {
    return { role: 'total_strong', labelText: joinedAll };
  }
  if (overall.hasWeakTotal) {
    return { role: 'total_weak', labelText: joinedAll };
  }

  return { role: 'unclassified', labelText: joinedAll };
}

function extractMaterialPayer(normalized: string): MaterialPayer {
  const hasReimbursed = WORKER_REIMBURSED_PATTERNS.some((re) => re.test(normalized));
  if (hasReimbursed) return 'worker_reimbursed';

  const clientMatch = CLIENT_MATERIAL_PATTERNS.some((re) => re.test(normalized));
  const workerMatch = WORKER_MATERIAL_PATTERNS.some((re) => re.test(normalized));

  if (clientMatch && !workerMatch) return 'client';
  if (workerMatch && !clientMatch) return 'worker';
  if (clientMatch && workerMatch) {
    if (/\b(without\s+material|bina\s+material)\b/i.test(normalized)) return 'client';
    if (/\bwith\s+material\b/i.test(normalized)) return 'worker';
  }
  return null;
}

function validateAndExtractDeadlineDate(normalized: string): DateExtractionResult {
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
    if (re.test(normalized)) return { date: label, warning: null, attemptedInvalid: false };
  }

  if (/\b(parso|day\s+after\s+tomorrow)\b/i.test(normalized)) {
    return { date: 'Day After Tomorrow', warning: null, attemptedInvalid: false };
  }
  if (/\b(kal\s+tak|tomorrow|udya)\b/i.test(normalized)) {
    return { date: 'Tomorrow', warning: null, attemptedInvalid: false };
  }
  if (/\b(aaj\s+tak|aaj\s+shaam|today|tonight|this\s+evening)\b/i.test(normalized)) {
    return { date: 'Today', warning: null, attemptedInvalid: false };
  }
  if (/\b(agle\s+hafte|next\s+week)\b/i.test(normalized)) {
    return { date: 'Next Week', warning: null, attemptedInvalid: false };
  }
  if (
    /\b(is\s+hafte|this\s+week|this\s+weekend|weekend|end\s+of\s+(?:the\s+)?week)\b/i.test(
      normalized
    )
  ) {
    return { date: 'This Week', warning: null, attemptedInvalid: false };
  }
  if (/\b(month\s+end|end\s+of\s+(?:the\s+)?month|mahine\s+ke\s+end)\b/i.test(normalized)) {
    return { date: 'Month End', warning: null, attemptedInvalid: false };
  }

  const monthRegexPart = Object.keys(MONTH_MAP).join('|');
  const dayMonthMatch = normalized.match(
    new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:tarikh\\s+)?(${monthRegexPart})\\b`, 'i')
  );
  if (dayMonthMatch) {
    const day = Number(dayMonthMatch[1]);
    const mon = MONTH_MAP[dayMonthMatch[2].toLowerCase()];
    if (mon) {
      const maxDays = MAX_DAYS_IN_MONTH[mon] ?? 31;
      if (day >= 1 && day <= maxDays) {
        return { date: `${day} ${mon}`, warning: null, attemptedInvalid: false };
      }
      return {
        date: null,
        warning: `Invalid date "${day} ${mon}" (${mon} has at most ${maxDays} days). Please speak a valid due date.`,
        attemptedInvalid: true,
      };
    }
  }

  const monthDayMatch = normalized.match(
    new RegExp(`\\b(${monthRegexPart})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i')
  );
  if (monthDayMatch) {
    const mon = MONTH_MAP[monthDayMatch[1].toLowerCase()];
    const day = Number(monthDayMatch[2]);
    if (mon) {
      const maxDays = MAX_DAYS_IN_MONTH[mon] ?? 31;
      if (day >= 1 && day <= maxDays) {
        return { date: `${day} ${mon}`, warning: null, attemptedInvalid: false };
      }
      return {
        date: null,
        warning: `Invalid date "${day} ${mon}" (${mon} has at most ${maxDays} days). Please speak a valid due date.`,
        attemptedInvalid: true,
      };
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
      return { date: `${day}${suffix}`, warning: null, attemptedInvalid: false };
    }
    return {
      date: null,
      warning: `Invalid calendar day "${day}". Please speak a valid date (1–31).`,
      attemptedInvalid: true,
    };
  }

  const relMatch = normalized.match(
    /\b(?:(?:in|within)\s+)?(\d+|ek|one|do|don|two|teen|three|chaar|char|four|paanch|panch|five|chhe|six|saat|seven|aath|eight|das|ten)\s+(?:din\s+(?:mein|me|tak|khatam|deadline)|days?)\b/i
  );
  if (relMatch) {
    const n = parseBaseToken(relMatch[1].toLowerCase());
    if (n !== null && n > 0) {
      return {
        date: n === 1 ? 'Tomorrow' : `In ${n} days`,
        warning: null,
        attemptedInvalid: false,
      };
    }
  }

  return { date: null, warning: null, attemptedInvalid: false };
}

function titleCase(str: string): string {
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function isValidCustomerCandidate(name: string): boolean {
  const clean = name.trim();
  if (clean.length < 2 || clean.length > 40) return false;
  if (/^\d+$/.test(clean)) return false;

  const words = clean.split(/\s+/);
  // First token (before any honorific like ji/sir) must be an actual name, not a stopword
  const firstLower = words[0].toLowerCase().replace(/\./g, '');
  if (NON_CUSTOMER_WORDS.has(firstLower)) return false;
  if (words.every((w) => NON_CUSTOMER_WORDS.has(w.toLowerCase().replace(/\./g, '')))) {
    return false;
  }
  return true;
}

/**
 * Extracts customer name from Romanized or Devanagari transcripts
 * e.g. "Sharma ji ke ghar...", "Mrs. Deshmukh", "client Rahul", "शर्मा जी".
 */
export function extractCustomerName(rawText: string): string {
  const input = rawText.trim();
  if (!input) return '';

  // 1. Honorific prefix: Mrs. Deshmukh, Mr. Sharma, Shri Patil
  const prefixTitleMatch = input.match(
    /\b(Mr\.?|Mrs\.?|Ms\.?|Dr\.?|Shri|Smt\.?)\s+([A-Za-z]{2,}(?:\s+[A-Za-z]{2,})?)/i
  );
  if (prefixTitleMatch) {
    const rawWords = prefixTitleMatch[2].split(/\s+/);
    if (!NON_CUSTOMER_WORDS.has(rawWords[0].toLowerCase())) {
      const keptWords = [rawWords[0]];
      if (rawWords[1] && !NON_CUSTOMER_WORDS.has(rawWords[1].toLowerCase())) {
        keptWords.push(rawWords[1]);
      }
      return `${prefixTitleMatch[1]} ${titleCase(keptWords.join(' '))}`.trim();
    }
  }

  // 2. Indian honorific suffix (Romanized): "Sharma ji", "Patil saheb", "Verma madam"
  const romanSuffixMatch = input.match(
    /\b([A-Za-z]{2,})\s+(ji|sahab|saheb|saab|sir|madam|mam|bhai|bhau|dada|kaka|tai|sheth|seth)\b/i
  );
  if (romanSuffixMatch) {
    const first = romanSuffixMatch[1];
    const honorific = romanSuffixMatch[2].toLowerCase();
    const formatted =
      honorific === 'sir' || honorific === 'madam' || honorific === 'mam'
        ? `${titleCase(first)} ${titleCase(honorific)}`
        : `${titleCase(first)} ${honorific}`;
    if (!NON_CUSTOMER_WORDS.has(first.toLowerCase()) && isValidCustomerCandidate(formatted)) {
      return formatted;
    }
  }

  // 2b. Attached Indian honorific suffix (common in en-IN STT): "Sharmaji", "Vermaji", "Patelsaab"
  const attachedHonorificMatch = input.match(
    /\b([A-Za-z]{4,})(ji|sahab|saheb|bhau|dada|kaka|sheth)\b/i
  );
  if (attachedHonorificMatch) {
    const wholeLower = attachedHonorificMatch[0].toLowerCase();
    const stemLower = attachedHonorificMatch[1].toLowerCase();
    const blockedAttached = new Set(['sabji', 'bhaji', 'darji', 'farji', 'marji', 'arzi', 'fauji', 'emoji', 'fiji']);
    if (
      !blockedAttached.has(wholeLower) &&
      !NON_CUSTOMER_WORDS.has(stemLower) &&
      !NON_CUSTOMER_WORDS.has(wholeLower)
    ) {
      return titleCase(attachedHonorificMatch[0]);
    }
  }

  // 3. Devanagari honorific suffix: "शर्मा जी", "देशमुख साहेब", "पाटील काका"
  const devaSuffixMatch = input.match(
    /([\u0900-\u097F]{2,})\s+(जी|साहेब|साहब|सर|मॅडम|मैडम|भाऊ|भाई|काका|ताई|दादा|शेठ)/
  );
  if (devaSuffixMatch) {
    const firstDeva = devaSuffixMatch[1];
    const fullDeva = `${firstDeva} ${devaSuffixMatch[2]}`;
    if (!NON_CUSTOMER_WORDS.has(firstDeva)) {
      return fullDeva;
    }
  }

  // 4. Explicit client/customer cue: "client Rahul", "customer Amit Patel", "owner Rajesh"
  const explicitCueMatch = input.match(
    /\b(?:client|customer|owner|party|naam|name)\s+(?:is\s+|hai\s+)?([A-Za-z]{2,}(?:\s+[A-Za-z]{2,})?)/i
  );
  if (explicitCueMatch) {
    const rawWords = explicitCueMatch[1].split(/\s+/);
    const nameTokens: string[] = [];
    for (const w of rawWords) {
      if (NON_CUSTOMER_WORDS.has(w.toLowerCase())) break;
      nameTokens.push(w);
    }
    if (nameTokens.length > 0) {
      return titleCase(nameTokens.join(' '));
    }
  }

  // 5. Possessive or site-preposition home/shop site: "Rahul ke ghar", "Amit's flat", "at Sharmaji house"
  const sitePossessiveMatch =
    input.match(
      /\b([A-Za-z]{3,})\s*(?:'s|\s+(?:ke|ki|ka|cha|chi|che))\s+(?:ghar|dukaan|dukan|shop|flat|office|house|home|site|bungalow|villa|kothi)\b/i
    ) ??
    input.match(
      /\b(?:at|for|in)\s+([A-Za-z]{3,})\s+(?:ghar|dukaan|dukan|shop|flat|office|house|home|site|bungalow|villa|kothi)\b/i
    );
  if (sitePossessiveMatch) {
    const word = sitePossessiveMatch[1];
    if (!NON_CUSTOMER_WORDS.has(word.toLowerCase())) {
      return titleCase(word);
    }
  }

  return '';
}

function cleanMaterialItemName(clauseText: string): string {
  const cleaned = clauseText
    .replace(
      /\b(material|materials|saman|saaman|samagri|total|kul|advance|kharchi|ka|ki|ke|ko|aur|and|rupaye|rupees|rs|inr|for|cost|price|worth|kaam|work|lagaya|liya)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  return titleCase(cleaned || 'Material');
}

function extractMaterialsFromMentions(
  tokens: string[],
  mentions: AmountMention[],
  windows: { leftTokens: string[]; rightTokens: string[]; allTokens: string[] }[],
  roles: { role: MentionRole; labelText: string }[]
): MaterialItem[] {
  const items: MaterialItem[] = [];
  for (let i = 0; i < mentions.length; i += 1) {
    if (roles[i].role === 'material') {
      // Prefer tokens near the item (left of amount for "Asian Paints 3500", or right for "3500 Asian Paints")
      const candidateToks =
        windows[i].leftTokens.length > 0 &&
        KNOWN_MATERIAL_ITEM_PATTERN.test(windows[i].leftTokens.join(' '))
          ? windows[i].leftTokens
          : windows[i].allTokens;
      const qtyMatch = candidateToks.join(' ').match(/\b(\d+\s*(?:litre|liter|ltr|kg|bag|bags|pcs|box|roll|coil)s?)\b/i);
      const name = cleanMaterialItemName(
        candidateToks.join(' ').replace(/\b\d+\s*(?:litre|liter|ltr|kg|bag|bags|pcs|box|roll|coil)s?\b/gi, ' ')
      );
      items.push({
        name,
        cost_inr: mentions[i].value,
        ...(qtyMatch ? { qty: qtyMatch[1] } : {}),
      });
    }
  }
  void tokens;
  return items;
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

  const stopWords = new Set([
    'ka', 'ki', 'ke', 'ko', 'se', 'mein', 'me', 'tak', 'aaj', 'kal', 'total', 'kul',
    'rupaye', 'rs', 'advance', 'kharchi', 'mila', 'mile', 'din', 'kaam',
    'hazar', 'sau', 'client', 'worker', 'khatam', 'hai', 'tha', 'hogaya',
    'unka', 'unki', 'unke', 'mera', 'meri', 'mere', 'humara', 'apna',
    'sahab', 'sir', 'madam', 'malik', 'dega', 'dunga', 'hoga', 'milega',
    'baje', 'tarikh', 'jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul',
    'aug', 'sep', 'oct', 'nov', 'dec', 'january', 'february', 'march',
    'april', 'june', 'july', 'august', 'september', 'october', 'november',
    'december', 'unhone', 'isliye', 'karne', 'bola', 'karo', 'bhi', 'aur',
  ]);
  const words = normalized
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(
      (w) =>
        w.length > 2 &&
        !stopWords.has(w) &&
        !(w in CARDINAL_WORDS) &&
        !(w in FRACTION_MODIFIERS)
    );

  if (words.length >= 2) return titleCase(`${words[0]} ${words[1]}`);
  if (words.length === 1) return titleCase(`${words[0]} Work`);
  return 'General Work';
}

function buildDiagnostics(params: {
  baseTotal: number;
  addendums: Addendum[];
  materialsList: MaterialItem[];
  materialPayer: MaterialPayer;
  advancePaid: number;
  deadlineDate: string | null;
  extraWarnings?: string[];
}): {
  missing_fields: string[];
  warnings: string[];
  confidence_score: number;
  base_total_inr: number;
  total_amount_inr: number;
  balance_due_inr: number;
} {
  const financials = computeJobTotals({
    baseTotal: params.baseTotal,
    addendums: params.addendums,
    materialsList: params.materialsList,
    materialPayer: params.materialPayer,
    advancePaid: params.advancePaid,
  });

  const missing_fields: string[] = [];
  const warnings: string[] = [...(params.extraWarnings ?? [])];

  if (!financials.total_amount_inr || financials.total_amount_inr <= 0) {
    missing_fields.push('total_amount_inr');
  }
  if (params.materialPayer === null) {
    missing_fields.push('material_payer');
  }
  if (!params.deadlineDate) {
    missing_fields.push('deadline_date');
  }

  if (params.advancePaid > financials.total_amount_inr && financials.total_amount_inr > 0) {
    warnings.push(
      `Advance (₹${params.advancePaid.toLocaleString('en-IN')}) exceeds Total (₹${financials.total_amount_inr.toLocaleString('en-IN')}). Please confirm or tap Fix Number to update Total.`
    );
  } else if (params.advancePaid > 0 && financials.total_amount_inr === 0) {
    warnings.push(
      `Advance (₹${params.advancePaid.toLocaleString('en-IN')}) recorded, but Total amount is missing.`
    );
  }

  const penalty = missing_fields.length * 0.14 + warnings.length * 0.15;
  const confidence_score = Number(Math.max(0.35, Math.min(0.97, 0.96 - penalty)).toFixed(2));

  return {
    missing_fields,
    warnings,
    confidence_score,
    base_total_inr: financials.base_total_inr,
    total_amount_inr: financials.total_amount_inr,
    balance_due_inr: financials.balance_due_inr,
  };
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function cleanAddendumLabel(rawLabel: string): string {
  const afterSaath = rawLabel.includes('ke saath')
    ? rawLabel.split(/ke\s+saath/i).slice(1).join(' ')
    : rawLabel;

  const replaced = (afterSaath.trim() || rawLabel)
    .replace(/\b(bahar|outside)\b/gi, 'Outside')
    .replace(/\b(darwaza|darwaja)\b/gi, 'Door')
    .replace(/\bkarne\s+bola\b|\bbola\b/gi, ' ');

  const cleaned = replaced
    .replace(
      /\b(extra|aur|kaam|alag|se|add|jodo|jod|badha|badhao|plus|additional|added|bhi|ka|ki|ke|ko|rupaye|rupees|rs|inr|kiya|hua|karna|karo|lagaya|banaya|ke\s+saath|unhone|inhone|isliye|aaj|mila|mile)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned || /^work$/i.test(cleaned)) {
    return 'Extra Work';
  }
  return titleCase(cleaned.split(/\s+/).slice(0, 4).join(' '));
}

/**
 * Parses messy Hinglish / Marathlish / English / Devanagari deal transcripts
 * into a structured JobRecord draft with strict closest-keyword number mapping.
 */
export function parseDealTranscript(text: string, lang: AppLanguage): JobRecord {
  const normalized = normalizeText(text);
  const tokens = normalized.split(' ').filter(Boolean);
  const mentions = extractAmountMentions(normalized).filter((m) => !m.isTimeOrDim);
  const nowIso = new Date().toISOString();
  const profile = getWorkerProfile();

  const windows = buildOwnedMentionWindows(tokens, mentions);
  const classifications = windows.map((w) => classifyMentionWindow(w));

  let baseTotal = 0;
  let advancePaid = 0;
  const addendums: Addendum[] = [];
  const advances_log: AdvanceLogEntry[] = [];
  const unclassifiedIndices: number[] = [];

  for (let idx = 0; idx < mentions.length; idx += 1) {
    const m = mentions[idx];
    const cls = classifications[idx];

    if (cls.role === 'extra') {
      addendums.push({
        description: cleanAddendumLabel(cls.labelText),
        amount_inr: m.value,
        timestamp: nowIso,
      });
    } else if (cls.role === 'advance') {
      // Strictly map advance without blindly adding unrelated numbers
      if (advancePaid === 0) {
        advancePaid = m.value;
        advances_log.push({
          amount_inr: m.value,
          note: 'Initial Advance',
          timestamp: nowIso,
        });
      }
    } else if (cls.role === 'total_strong') {
      if (baseTotal === 0) {
        baseTotal = m.value;
      } else {
        unclassifiedIndices.push(idx);
      }
    } else if (cls.role === 'total_weak') {
      if (baseTotal === 0) {
        baseTotal = m.value;
      } else {
        unclassifiedIndices.push(idx);
      }
    } else if (cls.role === 'balance' || cls.role === 'material') {
      // Balance or individual material line items handled separately
    } else {
      unclassifiedIndices.push(idx);
    }
  }

  // Fallback assignment ONLY for genuinely unclassified numbers (never overwrite/sum unrelated cues)
  if (baseTotal === 0 && unclassifiedIndices.length > 0) {
    const firstIdx = unclassifiedIndices.shift()!;
    baseTotal = mentions[firstIdx].value;
  }
  if (advancePaid === 0 && unclassifiedIndices.length > 0) {
    const advIdx = unclassifiedIndices.shift()!;
    const advVal = mentions[advIdx].value;
    advancePaid = advVal;
    advances_log.push({
      amount_inr: advVal,
      note: 'Initial Advance',
      timestamp: nowIso,
    });
  }

  const materials_list = extractMaterialsFromMentions(tokens, mentions, windows, classifications);
  const material_payer = extractMaterialPayer(normalized);
  const dateResult = validateAndExtractDeadlineDate(normalized);
  const deadline_date = dateResult.date;
  const customer_name = extractCustomerName(text);
  const job_type = extractJobType(normalized);

  const extraWarnings = dateResult.warning ? [dateResult.warning] : [];

  const diagnostics = buildDiagnostics({
    baseTotal,
    addendums,
    materialsList: materials_list,
    materialPayer: material_payer,
    advancePaid,
    deadlineDate: deadline_date,
    extraWarnings,
  });

  return {
    id: createId(),
    customer_name,
    job_type,
    base_total_inr: diagnostics.base_total_inr,
    total_amount_inr: diagnostics.total_amount_inr,
    advance_paid_inr: advancePaid,
    balance_due_inr: diagnostics.balance_due_inr,
    addendums,
    materials_list,
    advances_log,
    proof_photos: [],
    material_payer,
    deadline_date,
    language: lang,
    confidence_score: diagnostics.confidence_score,
    missing_fields: diagnostics.missing_fields,
    warnings: diagnostics.warnings,
    status: 'draft',
    sha256_hash: null,
    engine_used: 'local',
    worker_name: profile.worker_name,
    worker_upi: profile.worker_upi,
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
  const nowIso = new Date().toISOString();
  let nextBaseTotal = getBaseTotalInr(currentDeal);
  let nextAdvance = currentDeal.advance_paid_inr;
  let nextAdvancesLog = [...(currentDeal.advances_log ?? [])];
  let nextMaterial = currentDeal.material_payer;
  let nextDeadline = currentDeal.deadline_date;
  let nextCustomer = currentDeal.customer_name ?? '';
  let dateWarning: string | null = null;

  if (fieldName === 'material_payer') {
    const detected = extractMaterialPayer(normalized);
    if (detected) {
      nextMaterial = detected;
    } else if (
      /\b(client|customer|owner|madam|sir|sahab|saheb|saab|malik|maalik|seth|unka|unki|unke|unko|gharwale|party|samne|woh|wo)\b/i.test(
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
  } else if (fieldName === 'customer_name') {
    const extracted = extractCustomerName(text);
    const cleanedRaw = text
      .replace(/\b(customer|client|name|naam|hai|is)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    nextCustomer = extracted || (cleanedRaw ? titleCase(cleanedRaw) : '');
  } else if (fieldName === 'total_amount_inr') {
    const amounts = extractAmountMentions(normalized).filter((m) => !m.isTimeOrDim);
    if (amounts.length > 0) {
      const addSum = (currentDeal.addendums ?? []).reduce((s, a) => s + a.amount_inr, 0);
      const matSum =
        currentDeal.material_payer === 'worker_reimbursed'
          ? (currentDeal.materials_list ?? []).reduce((s, m) => s + m.cost_inr, 0)
          : 0;
      nextBaseTotal = Math.max(0, amounts[0].value - addSum - matSum);
    }
  } else if (fieldName === 'advance_paid_inr') {
    if (/\b(zero|nahi|nai|nothing|kuch\s+nahi|nil)\b/i.test(normalized)) {
      nextAdvance = 0;
      nextAdvancesLog = [];
    } else {
      const amounts = extractAmountMentions(normalized).filter((m) => !m.isTimeOrDim);
      if (amounts.length > 0) {
        nextAdvance = amounts[0].value;
        nextAdvancesLog = [
          {
            amount_inr: nextAdvance,
            note: 'Initial Advance',
            timestamp: nowIso,
          },
        ];
      }
    }
  } else if (fieldName === 'deadline_date') {
    const dateResult = validateAndExtractDeadlineDate(normalized);
    if (dateResult.attemptedInvalid) {
      nextDeadline = null;
      dateWarning = dateResult.warning;
    } else if (dateResult.date) {
      nextDeadline = dateResult.date;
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

  const existingDateWarnings =
    fieldName !== 'deadline_date' && nextDeadline === null
      ? (currentDeal.warnings ?? []).filter((w) => /invalid/i.test(w))
      : [];

  const diagnostics = buildDiagnostics({
    baseTotal: nextBaseTotal,
    addendums: currentDeal.addendums ?? [],
    materialsList: currentDeal.materials_list ?? [],
    materialPayer: nextMaterial,
    advancePaid: nextAdvance,
    deadlineDate: nextDeadline,
    extraWarnings: dateWarning ? [dateWarning] : existingDateWarnings,
  });

  return {
    ...currentDeal,
    customer_name: nextCustomer,
    base_total_inr: diagnostics.base_total_inr,
    total_amount_inr: diagnostics.total_amount_inr,
    advance_paid_inr: nextAdvance,
    advances_log: nextAdvancesLog,
    balance_due_inr: diagnostics.balance_due_inr,
    material_payer: nextMaterial,
    deadline_date: nextDeadline,
    confidence_score: diagnostics.confidence_score,
    missing_fields: diagnostics.missing_fields,
    warnings: diagnostics.warnings,
    updated_at: nowIso,
  };
}

/**
 * Checks whether a normalized mid-job clause represents EXTRA WORK / ADDENDUM.
 * Checked strictly BEFORE advance/kharchi cues so extra jobs like
 * "बाहर का दरवाजा भी पेंट करने बोला इसलिए 4000 और ऐड करो" never leak into advance_paid_inr.
 */
function isExtraWorkClause(clause: string, rawText: string): boolean {
  if (/\baur\s+(?:advance|kharchi|token|peshgi|bayana|mila|paid|diya)\b/i.test(clause)) {
    // Only count as extra if there is ALSO an explicit extra item after that, handled by separate mention window
    return /\b(extra|addendum|balcony|switch)\b/i.test(clause);
  }

  const hasRomanExtra =
    /\b(extra|add|aur\s+kaam|aur\s+add|aur\s+jodo|alag\s+se|bhi|darwaza|darwaja|door|balcony|switch|paint\s+karne|jodo|jod|badha|badhao|plus|additional|added|addendum|karne\s+bola)\b/i.test(
      clause
    );
  if (hasRomanExtra) return true;

  // Fallback raw Devanagari cue check in case of unspaced combinations
  return /(अतिरिक्त|एक्स्ट्रा|और\s*(?:ऐड|एड|काम|जोड़)|ऐड|एड|जोड़ो|भी|अलग\s*से|दरवाजा|बालकनी|पेंट\s*करने)/.test(
    rawText
  ) && !/(एडवांस|खर्ची|मिला|मिळाले)/.test(rawText);
}

export function parseSingleMaterialText(text: string): {
  name: string;
  cost_inr: number;
} | null {
  const normalized = normalizeText(text);
  const mentions = extractAmountMentions(normalized).filter((m) => !m.isTimeOrDim);
  if (mentions.length === 0) return null;
  const amount = mentions[mentions.length - 1].value;
  if (amount <= 0) return null;
  const cleanedName = text
    .replace(/[₹]/g, ' ')
    .replace(/\b(?:rs|inr|rupaye|rupees|cost|price|ka|ki|ke|only)\b/gi, ' ')
    .replace(/\d+(?:,\d+)*(?:\.\d+)?k?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    name: cleanedName ? titleCase(cleanedName) : 'Material Item',
    cost_inr: Math.round(amount),
  };
}

/**
 * Parses mid-job spoken updates ("kharchi" advances AND/OR extra-work addendums),
 * cleanly routing Extra Work -> `addendums` (increasing `total_amount_inr` & `balance_due_inr`)
 * and Advance/Kharchi -> `advance_paid_inr` + `advances_log`.
 * An optional `intentHint` lets explicit UI buttons ("+ Add Extra Work" vs "+ Log Kharchi")
 * disambiguate bare phrases cleanly while preserving `'auto'` detection.
 */
export function parseJobUpdateTranscript(
  text: string,
  currentJob: JobRecord,
  intentHint: 'auto' | 'extra' | 'kharchi' = 'auto'
): JobRecord {
  const normalized = normalizeText(text);
  const tokens = normalized.split(' ').filter(Boolean);
  const mentions = extractAmountMentions(normalized).filter((m) => !m.isTimeOrDim);
  const nowIso = new Date().toISOString();

  const windows = buildOwnedMentionWindows(tokens, mentions);

  let addedAdvance = 0;
  const newAddendums: Addendum[] = [];
  const newAdvanceEntries: AdvanceLogEntry[] = [];
  const unclassified: number[] = [];

  for (let idx = 0; idx < mentions.length; idx += 1) {
    const m = mentions[idx];
    const clause = windows[idx]?.allTokens.join(' ') ?? '';
    const isExtra = isExtraWorkClause(clause, text);
    const hasAdvCue = windows[idx]?.allTokens.some((t) => ADVANCE_CUES.has(t)) ?? false;

    if (intentHint === 'extra' && !hasAdvCue) {
      newAddendums.push({
        description: cleanAddendumLabel(clause || normalized),
        amount_inr: m.value,
        timestamp: nowIso,
      });
    } else if (intentHint === 'kharchi' && !isExtra) {
      addedAdvance += m.value;
      const isKharchi = /\bkharchi\b/i.test(clause) || /खर्ची/.test(text);
      newAdvanceEntries.push({
        amount_inr: m.value,
        note: isKharchi ? 'Mid-job Kharchi' : 'Advance Payment',
        timestamp: nowIso,
      });
    } else if (isExtra) {
      newAddendums.push({
        description: cleanAddendumLabel(clause),
        amount_inr: m.value,
        timestamp: nowIso,
      });
    } else if (hasAdvCue) {
      addedAdvance += m.value;
      const isKharchi = /\bkharchi\b/i.test(clause) || /खर्ची/.test(text);
      newAdvanceEntries.push({
        amount_inr: m.value,
        note: isKharchi ? 'Mid-job Kharchi' : 'Advance Payment',
        timestamp: nowIso,
      });
    } else {
      // Check if clause names a work item/location rather than bare number
      if (
        /\b(painting|paint|wiring|plumbing|carpentry|tiles|welding|door|darwaza|wall|hall|kitchen|bathroom|balcony|kaam|work|material|saman)\b/i.test(
          clause
        )
      ) {
        newAddendums.push({
          description: cleanAddendumLabel(clause),
          amount_inr: m.value,
          timestamp: nowIso,
        });
      } else {
        unclassified.push(m.value);
      }
    }
  }

  // If user only typed/spoke a bare amount (e.g. "500") with zero extra-work cues, record based on hint
  if (addedAdvance === 0 && newAddendums.length === 0 && unclassified.length > 0) {
    const bareAmount = unclassified[0];
    if (intentHint === 'extra') {
      newAddendums.push({
        description: 'Extra Work',
        amount_inr: bareAmount,
        timestamp: nowIso,
      });
    } else {
      addedAdvance = bareAmount;
      newAdvanceEntries.push({
        amount_inr: bareAmount,
        note: intentHint === 'kharchi' ? 'Mid-job Kharchi' : 'Advance Payment',
        timestamp: nowIso,
      });
    }
  }

  const baseTotal = getBaseTotalInr(currentJob);
  const nextAddendums = [...(currentJob.addendums ?? []), ...newAddendums];
  const nextAdvance = currentJob.advance_paid_inr + addedAdvance;
  const nextAdvancesLog = [...(currentJob.advances_log ?? []), ...newAdvanceEntries];

  const diagnostics = buildDiagnostics({
    baseTotal,
    addendums: nextAddendums,
    materialsList: currentJob.materials_list ?? [],
    materialPayer: currentJob.material_payer,
    advancePaid: nextAdvance,
    deadlineDate: currentJob.deadline_date,
  });

  const nextStatus =
    currentJob.status === 'settled' && diagnostics.balance_due_inr > 0
      ? 'client_confirmed'
      : currentJob.status;

  return {
    ...currentJob,
    base_total_inr: diagnostics.base_total_inr,
    total_amount_inr: diagnostics.total_amount_inr,
    advance_paid_inr: nextAdvance,
    advances_log: nextAdvancesLog,
    balance_due_inr: diagnostics.balance_due_inr,
    addendums: nextAddendums,
    confidence_score: diagnostics.confidence_score,
    missing_fields: diagnostics.missing_fields,
    warnings: diagnostics.warnings,
    status: nextStatus,
    updated_at: nowIso,
  };
}

// Backward-compatible alias
export const applyMidJobUpdate = parseJobUpdateTranscript;

import {
  formatSpeechErrorMessage,
  mergeSpeechSegments,
  startSpeechRecognition,
} from './speech';
import {
  applyMidJobUpdate,
  parseDealTranscript,
  parseFollowUpAnswer,
  parseJobUpdateTranscript,
  parseSingleMaterialText,
} from './localParser';
import { computeDealHash } from './crypto';
import {
  computeVaultTotals,
  exportAgreementPdf,
  exportFinalBillPdf,
  exportProofOfWorkPdf,
} from '../components/PdfExport';
import { parseDealHybrid, shouldUseCloudRefinement } from './hybridRouter';
import { computeJobTotals, type JobRecord } from '../types/job';
import { normalizeJobRecord } from '../store/vaultDb';

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}\n  expected: ${String(expected)}\n  actual:   ${String(actual)}`);
  }
}

function assertIncludes(arr: string[], item: string, message: string): void {
  if (!arr.includes(item)) {
    throw new Error(`${message}\n  expected "${item}" in [${arr.join(', ')}]`);
  }
}

function assertTrue(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

// 1. Canonical spec demo sentence (missing material_payer)
const case1 = parseDealTranscript(
  'Teen din ka hall painting, total 4500 rupaye, 1000 advance aaj mila, Sunday tak khatam',
  'hi-IN'
);
assertEqual(case1.job_type, 'Hall Painting', 'Case 1 job_type');
assertEqual(case1.total_amount_inr, 4500, 'Case 1 total');
assertEqual(case1.advance_paid_inr, 1000, 'Case 1 advance');
assertEqual(case1.balance_due_inr, 3500, 'Case 1 balance');
assertEqual(case1.material_payer, null, 'Case 1 material_payer null');
assertEqual(case1.deadline_date, 'Sunday', 'Case 1 deadline');
assertIncludes(case1.missing_fields, 'material_payer', 'Case 1 missing material_payer');

// 1b. Follow-up answer preserves other fields
const case1AfterFollowup = parseFollowUpAnswer('Paint client dega', 'material_payer', case1);
assertEqual(case1AfterFollowup.material_payer, 'client', 'Case 1b follow-up material_payer');
assertEqual(case1AfterFollowup.total_amount_inr, 4500, 'Case 1b preserved total');
assertEqual(case1AfterFollowup.advance_paid_inr, 1000, 'Case 1b preserved advance');
assertEqual(case1AfterFollowup.deadline_date, 'Sunday', 'Case 1b preserved deadline');
assertEqual(case1AfterFollowup.missing_fields.length, 0, 'Case 1b no missing fields');

// 2. Spoken Hinglish fractions + kharchi + client material
const case2 = parseDealTranscript(
  'Kitchen plumbing kaam sawa chaar hazar tay hua, dedh hazar kharchi mili, madam saman dengi, kal tak',
  'hi-IN'
);
assertEqual(case2.job_type, 'Kitchen Plumbing', 'Case 2 job_type');
assertEqual(case2.total_amount_inr, 4250, 'Case 2 sawa chaar hazar = 4250');
assertEqual(case2.advance_paid_inr, 1500, 'Case 2 dedh hazar kharchi = 1500');
assertEqual(case2.balance_due_inr, 2750, 'Case 2 balance');
assertEqual(case2.material_payer, 'client', 'Case 2 madam = client');
assertEqual(case2.deadline_date, 'Tomorrow', 'Case 2 kal tak = Tomorrow');

// 3. Unpunctuated speech recognition output with saade chaar hazar & worker material
const case3 = parseDealTranscript(
  'Shop wiring ka kaam saade chaar hazar with material ek hazar token aaj mila Monday tak khatam',
  'hi-IN'
);
assertEqual(case3.job_type, 'Shop Wiring', 'Case 3 job_type');
assertEqual(case3.total_amount_inr, 4500, 'Case 3 saade chaar hazar = 4500');
assertEqual(case3.advance_paid_inr, 1000, 'Case 3 ek hazar token = 1000');
assertEqual(case3.material_payer, 'worker', 'Case 3 with material = worker');
assertEqual(case3.deadline_date, 'Monday', 'Case 3 deadline');

// 4. Extra work / addendum + Marathlish + k-suffix
const case4 = parseDealTranscript(
  'Bathroom tile work 4.5k, aath sau bayana, 500 extra balcony, saman mera, Friday tak',
  'mr-IN'
);
assertEqual(case4.total_amount_inr, 5000, 'Case 4 total (4.5k + 500 extra)');
assertEqual(case4.advance_paid_inr, 800, 'Case 4 aath sau bayana = 800');
assertEqual(case4.addendums.length, 1, 'Case 4 has 1 addendum');
assertEqual(case4.addendums[0].amount_inr, 500, 'Case 4 addendum = 500');
assertEqual(case4.material_payer, 'worker', 'Case 4 saman mera = worker');
assertEqual(case4.deadline_date, 'Friday', 'Case 4 deadline');

// 5. Devanagari digits + Devanagari words (Marathi/Hindi)
const case5 = parseDealTranscript(
  'दरवाजा पेंटिंग काम ३००० रुपये ५०० अॅडव्हान्स उद्या पर्यंत पूर्ण मालक सामान देणार',
  'mr-IN'
);
assertEqual(case5.total_amount_inr, 3000, 'Case 5 Devanagari 3000');
assertEqual(case5.advance_paid_inr, 500, 'Case 5 Devanagari 500');
assertEqual(case5.material_payer, 'client', 'Case 5 मालक = client');
assertEqual(case5.deadline_date, 'Tomorrow', 'Case 5 उद्या = Tomorrow');

// 6. Safety check: advance > total triggers warning, and Fix Number clears it
const case6 = parseDealTranscript(
  'Gate welding kaam dhai hazar, 3000 advance mila, malik saman dega, Saturday tak',
  'hi-IN'
);
assertEqual(case6.total_amount_inr, 2500, 'Case 6 dhai hazar = 2500');
assertEqual(case6.advance_paid_inr, 3000, 'Case 6 advance = 3000');
assertTrue(case6.warnings.length > 0, 'Case 6 triggers advance > total warning');

const case6Fixed = parseFollowUpAnswer('teen hazar paanch sau', 'total_amount_inr', case6);
assertEqual(case6Fixed.total_amount_inr, 3500, 'Case 6b fixed total = 3500');
assertEqual(case6Fixed.balance_due_inr, 500, 'Case 6b fixed balance = 500');
assertEqual(case6Fixed.warnings.length, 0, 'Case 6b warning cleared after fix');

// 7. Additional Hinglish fraction check: sawa do hazar & chhe sau
const case7 = parseDealTranscript(
  'AC repair sawa do hazar, chhe sau peshgi, client pays, 2 din mein khatam',
  'en-IN'
);
assertEqual(case7.total_amount_inr, 2250, 'Case 7 sawa do hazar = 2250');
assertEqual(case7.advance_paid_inr, 600, 'Case 7 chhe sau peshgi = 600');
assertEqual(case7.material_payer, 'client', 'Case 7 client pays');
assertEqual(case7.deadline_date, 'In 2 days', 'Case 7 2 din mein');

// 8. Mid-job advance + extra balcony work addendum
const case8 = applyMidJobUpdate(
  'Aaj 500 aur advance mila aur 600 ka extra balcony work kiya',
  case1AfterFollowup
);
assertEqual(case8.total_amount_inr, 5100, 'Case 8 total updated to 5100');
assertEqual(case8.advance_paid_inr, 1500, 'Case 8 advance updated to 1500');
assertEqual(case8.balance_due_inr, 3600, 'Case 8 balance updated to 3600');
assertEqual(case8.addendums.length, 1, 'Case 8 has 1 addendum');
assertEqual(case8.addendums[0].amount_inr, 600, 'Case 8 addendum amount = 600');

// 10. Follow-up mic speech variations (Romanized + Devanagari Hindi/Marathi)
assertEqual(
  parseFollowUpAnswer('sahab denge', 'material_payer', case1).material_payer,
  'client',
  'Follow-up: sahab denge -> client'
);
assertEqual(
  parseFollowUpAnswer('sir denge', 'material_payer', case1).material_payer,
  'client',
  'Follow-up: sir denge -> client'
);
assertEqual(
  parseFollowUpAnswer('me khup dunga', 'material_payer', case1).material_payer,
  'worker',
  'Follow-up: me khup dunga -> worker'
);
assertEqual(
  parseFollowUpAnswer('साहब देंगे', 'material_payer', case1).material_payer,
  'client',
  'Follow-up Devanagari: साहब देंगे -> client'
);
assertEqual(
  parseFollowUpAnswer('सर देंगे', 'material_payer', case1).material_payer,
  'client',
  'Follow-up Devanagari: सर देंगे -> client'
);
assertEqual(
  parseFollowUpAnswer('मैं खुद दूंगा', 'material_payer', case1).material_payer,
  'worker',
  'Follow-up Devanagari: मैं खुद दूंगा -> worker'
);
assertEqual(
  parseFollowUpAnswer('में खुप दूंगा', 'material_payer', case1).material_payer,
  'worker',
  'Follow-up Devanagari STT typo: में खुप दूंगा -> worker'
);
assertEqual(
  parseFollowUpAnswer('मी स्वतः देईन', 'material_payer', case1).material_payer,
  'worker',
  'Follow-up Marathi: मी स्वतः देईन -> worker'
);

// 11. Vault Earned vs Pending totals math
const settledSample = {
  ...case1AfterFollowup,
  id: 'seed-1',
  total_amount_inr: 6200,
  advance_paid_inr: 6200,
  balance_due_inr: 0,
  status: 'settled' as const,
};
const pendingSample = {
  ...case1AfterFollowup,
  id: 'pending-1',
  status: 'client_confirmed' as const,
};
const totals = computeVaultTotals([settledSample, pendingSample]);
assertEqual(totals.earned, 7200, 'Vault earned = 6200 settled + 1000 advance');
assertEqual(totals.pending, 3500, 'Vault pending = 3500 due');
assertEqual(totals.settledCount, 1, 'Vault settled count = 1');
assertEqual(totals.pendingCount, 1, 'Vault pending count = 1');

// 12. Hybrid AI Router gating + silent fallback check
assertEqual(
  shouldUseCloudRefinement(case1AfterFollowup, 'Hall painting 4500', 'local'),
  false,
  'Local mode never triggers cloud refinement'
);
assertEqual(
  shouldUseCloudRefinement(case1AfterFollowup, 'Hall painting 4500', 'hybrid_ai'),
  false,
  'High-confidence short deal skips cloud refinement'
);
assertEqual(
  shouldUseCloudRefinement(
    { ...case1, confidence_score: 0.65 },
    'Messy low confidence transcript',
    'hybrid_ai'
  ),
  true,
  'Low-confidence deal (<0.75) in hybrid_ai triggers cloud refinement'
);

// 13. English spoken number words & natural Indian English phrases
const enCase = parseDealTranscript(
  'Kitchen plumbing total four thousand five hundred rupees, fifteen hundred advance paid, materials by homeowner, finish by Friday',
  'en-IN'
);
assertEqual(enCase.job_type, 'Kitchen Plumbing', 'English job_type');
assertEqual(enCase.total_amount_inr, 4500, 'English four thousand five hundred = 4500');
assertEqual(enCase.advance_paid_inr, 1500, 'English fifteen hundred = 1500');
assertEqual(enCase.balance_due_inr, 3000, 'English balance = 3000');
assertEqual(enCase.material_payer, 'client', 'English homeowner -> client');
assertEqual(enCase.deadline_date, 'Friday', 'English deadline = Friday');

// 14. Rich Marathi Devanagari voice transcript & follow-up
const mrCase = parseDealTranscript(
  'हॉल रंगकाम साडे चार हजार रुपये, दीड हजार आगाऊ मिळाले, रविवार पर्यंत पूर्ण',
  'mr-IN'
);
assertEqual(mrCase.job_type, 'Hall Painting', 'Marathi हॉल रंगकाम -> Hall Painting');
assertEqual(mrCase.total_amount_inr, 4500, 'Marathi साडे चार हजार = 4500');
assertEqual(mrCase.advance_paid_inr, 1500, 'Marathi दीड हजार आगाऊ = 1500');
assertEqual(mrCase.deadline_date, 'Sunday', 'Marathi रविवार -> Sunday');
assertEqual(
  parseFollowUpAnswer('मी स्वतः देईन', 'material_payer', mrCase).material_payer,
  'worker',
  'Marathi follow-up मी स्वतः देईन -> worker'
);
assertEqual(
  parseFollowUpAnswer('I will pay from my side', 'material_payer', mrCase).material_payer,
  'worker',
  'English follow-up I will pay -> worker'
);

// 15. Hindi/Marathi Devanagari calendar dates never render raw Hindi sentence
const hindiDateCase = parseFollowUpAnswer(
  'काम 20 जनवरी तक होगा',
  'deadline_date',
  case1
);
assertEqual(
  hindiDateCase.deadline_date,
  '20 Jan',
  'Devanagari date follow-up काम 20 जनवरी तक होगा -> 20 Jan'
);
const marathiDateCase = parseDealTranscript(
  'किचन प्लंबिंग 5000 रुपये 15 जानेवारी पर्यंत पूर्ण',
  'mr-IN'
);
assertEqual(marathiDateCase.total_amount_inr, 5000, 'Marathi calendar date does not confuse total 5000 with day 15');
assertEqual(marathiDateCase.deadline_date, '15 Jan', 'Marathi date 15 जानेवारी -> 15 Jan');

// 16. PASS A REQUIRED CASE 1: Devanagari Wall Painting with advance before kul total
const passA1 = parseDealTranscript(
  'वॉल पेंटिंग का काम 5000 एडवांस 25000 का कुल काम सामान साहब देंगे',
  'hi-IN'
);
assertEqual(passA1.job_type, 'Wall Painting', 'PassA1 job_type = Wall Painting');
assertEqual(passA1.total_amount_inr, 25000, 'PassA1 total = 25000');
assertEqual(passA1.advance_paid_inr, 5000, 'PassA1 advance = 5000');
assertEqual(passA1.balance_due_inr, 20000, 'PassA1 balance = 20000');
assertEqual(passA1.material_payer, 'client', 'PassA1 materials = client');
assertEqual(passA1.advances_log.length, 1, 'PassA1 advances_log has initial entry');
assertEqual(passA1.advances_log[0].amount_inr, 5000, 'PassA1 advances_log[0] = 5000');

// 17. PASS A REQUIRED CASE 2: Customer name + Hall painting in Hinglish
const passA2 = parseDealTranscript(
  'Sharma ji ke ghar hall painting 40000 total, 10000 advance mila, saman client ka, Sunday tak',
  'hi-IN'
);
assertEqual(passA2.customer_name, 'Sharma ji', 'PassA2 customer_name = Sharma ji');
assertEqual(passA2.job_type, 'Hall Painting', 'PassA2 job_type = Hall Painting');
assertEqual(passA2.total_amount_inr, 40000, 'PassA2 total = 40000');
assertEqual(passA2.advance_paid_inr, 10000, 'PassA2 advance = 10000');
assertEqual(passA2.balance_due_inr, 30000, 'PassA2 balance = 30000');
assertEqual(passA2.material_payer, 'client', 'PassA2 materials = client');
assertEqual(passA2.deadline_date, 'Sunday', 'PassA2 deadline = Sunday');

// 18. PASS A REQUIRED CASE 3: Mid-job Devanagari extra work -> addendums (NEVER advance!)
const passA3 = parseJobUpdateTranscript(
  'वॉल पेंटिंग के साथ उन्होंने बाहर का दरवाजा भी पेंट करने बोला इसलिए 4000 और ऐड करो',
  passA1
);
assertEqual(passA3.addendums.length, 1, 'PassA3 adds 1 addendum');
assertEqual(passA3.addendums[0].amount_inr, 4000, 'PassA3 addendum amount = 4000');
assertEqual(passA3.total_amount_inr, 29000, 'PassA3 total increases to 29000');
assertEqual(passA3.advance_paid_inr, 5000, 'PassA3 advance unchanged at 5000');
assertEqual(passA3.balance_due_inr, 24000, 'PassA3 balance increases to 24000');

// 19. PASS A REQUIRED CASE 4: Mid-job Devanagari kharchi -> advance_paid_inr + advances_log
const passA4 = parseJobUpdateTranscript('2000 खर्ची मिला', passA3);
assertEqual(passA4.advance_paid_inr, 7000, 'PassA4 advance updated to 7000');
assertEqual(passA4.advances_log.length, 2, 'PassA4 advances_log has 2 entries');
assertEqual(passA4.advances_log[1].amount_inr, 2000, 'PassA4 advances_log[1] = 2000');
assertEqual(passA4.balance_due_inr, 22000, 'PassA4 balance reduced to 22000');

// 20. PASS A REQUIRED CASE 5: Impossible calendar date "30 Feb" rejected with warning
const invalidDateDeal = parseDealTranscript('Hall painting 10000 total, 30 Feb tak', 'hi-IN');
assertEqual(invalidDateDeal.deadline_date, null, 'Invalid date 30 Feb rejected (deadline null)');
assertTrue(invalidDateDeal.warnings.length > 0, 'Invalid date 30 Feb emits warning');
const invalidFollowUp = parseFollowUpAnswer('31 Apr', 'deadline_date', passA2);
assertEqual(invalidFollowUp.deadline_date, null, 'Invalid follow-up date 31 Apr rejected');
assertTrue(invalidFollowUp.warnings.length > 0, 'Invalid follow-up date 31 Apr emits warning');

// 21. PASS A: Balance equation, materials_list, customer follow-up, legacy migration & hybrid AI trigger
const matDeal = parseDealTranscript(
  'Mrs. Deshmukh kitchen painting 10000 total, Asian Paints 3500, Putty 800, 2000 advance',
  'en-IN'
);
assertEqual(matDeal.customer_name, 'Mrs. Deshmukh', 'Customer title Mrs. Deshmukh extracted');
assertEqual(matDeal.materials_list.length, 2, 'Materials list extracted 2 items');
const calcReimbursed = computeJobTotals({
  baseTotal: 10000,
  addendums: [{ description: 'Door', amount_inr: 2000, timestamp: '2026-11-29T00:00:00Z' }],
  materialsList: matDeal.materials_list,
  materialPayer: 'worker_reimbursed',
  advancePaid: 2000,
});
assertEqual(calcReimbursed.total_amount_inr, 16300, 'Worker reimbursed includes 10000 + 2000 + 4300');
assertEqual(calcReimbursed.balance_due_inr, 14300, 'Worker reimbursed balance = 16300 - 2000 = 14300');

assertEqual(
  shouldUseCloudRefinement(passA1, 'वॉल पेंटिंग का काम 5000 एडवांस', 'hybrid_ai'),
  true,
  'Hybrid AI routes Devanagari transcript cleanly'
);

const legacyNormalized = normalizeJobRecord({
  id: 'legacy-1',
  job_type: 'Hall Painting',
  total_amount_inr: 4500,
  advance_paid_inr: 1000,
  balance_due_inr: 3500,
  addendums: [],
  material_payer: 'client',
  deadline_date: 'Sunday',
  language: 'hi-IN',
  confidence_score: 0.95,
  missing_fields: [],
  warnings: [],
  status: 'sent',
  sha256_hash: null,
  engine_used: 'local',
  created_at: '2026-11-28T10:00:00Z',
  updated_at: '2026-11-28T10:00:00Z',
} as unknown as JobRecord);
assertEqual(legacyNormalized.customer_name, '', 'Legacy record normalized with empty customer_name');
assertEqual(legacyNormalized.advances_log.length, 1, 'Legacy advance migrated into advances_log');
assertTrue(Boolean(legacyNormalized.worker_name) && Boolean(legacyNormalized.worker_upi), 'Legacy record populated worker defaults');

// 9. SHA-256 cryptographic receipt digest check & silent hybrid fallback
(async () => {
  const hash1 = await computeDealHash(case1AfterFollowup);
  const hash2 = await computeDealHash(case8);
  assertEqual(hash1.length, 64, 'SHA-256 hash length = 64 hex chars');
  assertEqual(hash2.length, 64, 'Updated SHA-256 hash length = 64 hex chars');
  assertTrue(hash1 !== hash2, 'SHA-256 hash changes after mid-job update');

  // Calling parseDealHybrid in hybrid_ai without browser fetch/server must silently fall back to local
  const fallbackDeal = await parseDealHybrid(
    'Some ambiguous long work description without numbers or dates at all right now',
    'hi-IN',
    'hybrid_ai'
  );
  assertEqual(fallbackDeal.engine_used, 'local', 'Hybrid fallback preserves local engine cleanly');

  // 22. PASS B: Explicit extra/kharchi mode hints, single material parse, & 3 executive PDF exports
  const matParsed = parseSingleMaterialText('Asian Paints 3500');
  assertTrue(matParsed !== null, 'Single material parsed');
  assertEqual(matParsed!.name, 'Asian Paints', 'Material item name parsed');
  assertEqual(matParsed!.cost_inr, 3500, 'Material item cost = 3500');

  const explicitExtra = parseJobUpdateTranscript('Outer gate polish 1500', passA4, 'extra');
  assertEqual(explicitExtra.addendums.length, passA4.addendums.length + 1, 'Explicit extra hint adds addendum');
  assertEqual(explicitExtra.advance_paid_inr, passA4.advance_paid_inr, 'Explicit extra hint preserves advance');

  const explicitKharchi = parseJobUpdateTranscript('1500', explicitExtra, 'kharchi');
  assertEqual(
    explicitKharchi.advance_paid_inr,
    explicitExtra.advance_paid_inr + 1500,
    'Explicit kharchi hint updates advance_paid_inr'
  );
  assertEqual(
    explicitKharchi.advances_log.length,
    explicitExtra.advances_log.length + 1,
    'Explicit kharchi hint appends advances_log'
  );

  // Executive PDF smoke checks (Agreement, Final Bill with real QR PNG, & Proof of Work)
  const agreementPdf = exportAgreementPdf(explicitKharchi, { saveToDisk: false });
  assertTrue(agreementPdf.fileName.startsWith('BoliPatti_Agreement_'), 'Agreement PDF filename valid');
  assertTrue((await agreementPdf.blob.text()).startsWith('%PDF-'), 'Agreement PDF header valid');

  const finalBillPdf = await exportFinalBillPdf(explicitKharchi, { saveToDisk: false });
  assertTrue(finalBillPdf.fileName.startsWith('BoliPatti_FinalBill_'), 'Final Bill PDF filename valid');
  assertTrue((await finalBillPdf.blob.text()).startsWith('%PDF-'), 'Final Bill PDF header valid');

  const proofPdf = exportProofOfWorkPdf(explicitKharchi, { saveToDisk: false });
  assertTrue(proofPdf.fileName.startsWith('BoliPatti_ProofOfWork_'), 'Proof of Work PDF filename valid');
  assertTrue((await proofPdf.blob.text()).startsWith('%PDF-'), 'Proof of Work PDF header valid');

  // 23. Voice engine segment deduplication & Hindi Devanagari tens / Rupee formatting
  assertEqual(
    mergeSpeechSegments([
      'Teen din',
      'Teen din ka hall painting',
      'Teen din ka hall painting 25000',
    ]),
    'Teen din ka hall painting 25000',
    'Deduplicates cumulative Android Chrome continuous results'
  );
  assertEqual(
    mergeSpeechSegments(['Sharma ji ke ghar 25000 ka', 'ka kul kaam 5000 advance']),
    'Sharma ji ke ghar 25000 ka kul kaam 5000 advance',
    'Merges word-boundary overlap across restarted sessions'
  );
  assertTrue(
    formatSpeechErrorMessage('network', false).includes('Chrome'),
    'Network error gives clear Chrome/Brave/Hybrid guidance'
  );

  const hindiSpoken = parseDealTranscript(
    'हॉल पेंटिंग ₹25,000 टोटल 5000 एडवांस पचीस तारीख तक',
    'hi-IN'
  );
  assertEqual(hindiSpoken.total_amount_inr, 25000, 'Google STT ₹25,000 parsed cleanly');
  assertEqual(hindiSpoken.advance_paid_inr, 5000, 'Hindi advance parsed alongside ₹ total');

  const hindiWordSpoken = parseDealTranscript('वॉल पेंटिंग पच्चीस हजार कुल पांच हजार एडवांस', 'hi-IN');
  assertEqual(hindiWordSpoken.total_amount_inr, 25000, 'Hindi words पच्चीस हजार = 25000');
  assertEqual(hindiWordSpoken.advance_paid_inr, 5000, 'Hindi words पांच हजार = 5000');

  // 24. Simulated continuous Web Speech runtime tests (premature onend auto-restart, language fallback, manual stop)
  const prevWindow = (globalThis as { window?: unknown }).window;
  try {
    const instances: Array<{
      lang: string;
      continuous: boolean;
      interimResults: boolean;
      onstart: ((ev: Event) => void) | null;
      onresult: ((ev: unknown) => void) | null;
      onerror: ((ev: unknown) => void) | null;
      onend: ((ev: Event) => void) | null;
      start: () => void;
      stop: () => void;
      abort: () => void;
    }> = [];

    class MockSpeechRecognition {
      lang = 'hi-IN';
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      onstart: ((ev: Event) => void) | null = null;
      onresult: ((ev: unknown) => void) | null = null;
      onerror: ((ev: unknown) => void) | null = null;
      onend: ((ev: Event) => void) | null = null;
      start() {
        instances.push(this);
        this.onstart?.({} as Event);
      }
      stop() {
        this.onend?.({} as Event);
      }
      abort() {
        this.onend?.({} as Event);
      }
    }

    let getUserMediaCalled = false;
    (globalThis as { window: unknown }).window = {
      isSecureContext: true,
      location: { hostname: 'bolipatti.vercel.app' },
      SpeechRecognition: MockSpeechRecognition,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      setInterval: globalThis.setInterval.bind(globalThis),
      clearInterval: globalThis.clearInterval.bind(globalThis),
    };
    const prevNav = (globalThis as { navigator?: unknown }).navigator;
    (globalThis as { navigator: unknown }).navigator = {
      userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0',
      mediaDevices: {
        getUserMedia: async () => {
          getUserMediaCalled = true;
          throw new Error('Must not steal Android Speech Service mic');
        },
      },
    };

    try {
    // Test A: Premature onend mid-sentence triggers automatic seamless restart without truncating
    const interimSnapshots: string[] = [];
    const autoRestartResult = await new Promise<string>((resolve, reject) => {
      startSpeechRecognition({
        lang: 'mr-IN',
        continuous: true,
        silenceTimeoutMs: 450,
        onVolume: () => {},
        onInterim: (t) => interimSnapshots.push(t),
        onFinal: (t) => resolve(t),
        onError: (err) => reject(new Error(`Unexpected error: ${err}`)),
      });

      // Trigger mr-IN -> hi-IN language fallback on instance 0
      instances[0].onerror?.({ error: 'language-not-supported' });
      assertEqual(instances.length, 2, 'Locale fallback created second recognition instance');
      assertEqual(instances[1].lang, 'hi-IN', 'mr-IN fell back cleanly to hi-IN');

      // Instance 1 emits first clause then prematurely ends after 30ms pause
      instances[1].onresult?.({
        resultIndex: 0,
        results: [{ isFinal: true, length: 1, 0: { transcript: 'वॉल पेंटिंग का काम 5000 एडवांस', confidence: 0.9 } }],
      });
      setTimeout(() => {
        instances[1].onend?.({} as Event);
      }, 30);

      // Instance 2 should auto-restart seamlessly and receive second clause
      setTimeout(() => {
        instances[2].onresult?.({
          resultIndex: 0,
          results: [{ isFinal: true, length: 1, 0: { transcript: '25000 का कुल काम सामान साहब देंगे', confidence: 0.92 } }],
        });
      }, 310);
    });

    assertEqual(getUserMediaCalled, false, 'Web Speech must NOT call getUserMedia concurrently on Android');
    assertTrue(instances.length >= 3, 'Auto-restarted seamlessly into a 3rd recognition instance');
    const parsedVoice = parseDealTranscript(autoRestartResult, 'mr-IN');
    assertEqual(parsedVoice.total_amount_inr, 25000, 'Restarted voice sentence kept total 25000');
    assertEqual(parsedVoice.advance_paid_inr, 5000, 'Restarted voice sentence kept advance 5000');
    assertEqual(parsedVoice.material_payer, 'client', 'Restarted voice sentence kept material payer');

    // Test B: Manual stop flushes latest interim/final words without losing speech
    const baseLen = instances.length;
    const manualResult = await new Promise<string>((resolve) => {
      const ctrl = startSpeechRecognition({
        lang: 'en-IN',
        continuous: true,
        silenceTimeoutMs: 2500,
        onFinal: (t) => resolve(t),
      });
      instances[baseLen].onresult?.({
        resultIndex: 0,
        results: [{ isFinal: false, length: 1, 0: { transcript: 'Kitchen painting 12000 total', confidence: 0.9 } }],
      });
      ctrl?.stop();
    });
    assertEqual(manualResult, 'Kitchen painting 12000 total', 'Manual stop flushes interim transcript cleanly');

    // Test C: Chrome en-IN multi-interim & split "25" + "000" MUST NOT collapse to "25"
    const baseLenC = instances.length;
    const enMultiInterims: string[] = [];
    const enMultiResult = await new Promise<string>((resolve) => {
      const ctrl = startSpeechRecognition({
        lang: 'en-IN',
        continuous: true,
        silenceTimeoutMs: 2500,
        onInterim: (t) => enMultiInterims.push(t),
        onFinal: (t) => resolve(t),
      });
      instances[baseLenC].onresult?.({
        resultIndex: 0,
        results: [
          {
            isFinal: false,
            length: 1,
            0: {
              transcript: 'work at sharmaji house of hall painting got 5000 advance and the total work is of',
              confidence: 0.9,
            },
          },
          {
            isFinal: false,
            length: 1,
            0: { transcript: '25', confidence: 0.9 },
          },
        ],
      });
      assertTrue(
        enMultiInterims[enMultiInterims.length - 1].includes('sharmaji') &&
          enMultiInterims[enMultiInterims.length - 1].includes('25'),
        'Multi-interim preserves first segment alongside trailing "25"'
      );
      instances[baseLenC].onresult?.({
        resultIndex: 0,
        results: [
          {
            isFinal: false,
            length: 1,
            0: {
              transcript: 'work at sharmaji house of hall painting got 5000 advance and the total work is of',
              confidence: 0.9,
            },
          },
          {
            isFinal: false,
            length: 1,
            0: { transcript: '25', confidence: 0.9 },
          },
          {
            isFinal: false,
            length: 1,
            0: { transcript: '000', confidence: 0.9 },
          },
        ],
      });
      ctrl?.stop();
    });
    const parsedEnMulti = parseDealTranscript(enMultiResult, 'en-IN');
    assertEqual(parsedEnMulti.customer_name, 'Sharmaji', 'en-IN extracts Sharmaji');
    assertEqual(parsedEnMulti.job_type, 'Hall Painting', 'en-IN extracts Hall Painting');
    assertEqual(parsedEnMulti.advance_paid_inr, 5000, 'en-IN preserves advance 5000');
    assertEqual(parsedEnMulti.total_amount_inr, 25000, 'en-IN joins split 25 + 000 into 25000');
    assertEqual(parsedEnMulti.balance_due_inr, 20000, 'en-IN calculates balance 20000');

    // Test D: Browser interim-buffer reset to bare "25" MUST preserve earlier spoken phrase
    const baseLenD = instances.length;
    const enResetResult = await new Promise<string>((resolve) => {
      const ctrl = startSpeechRecognition({
        lang: 'en-IN',
        continuous: true,
        silenceTimeoutMs: 2500,
        onFinal: (t) => resolve(t),
      });
      instances[baseLenD].onresult?.({
        resultIndex: 0,
        results: [
          {
            isFinal: false,
            length: 1,
            0: {
              transcript: 'work at sharmaji house of hall painting got 5000 advance and the total work is of',
              confidence: 0.9,
            },
          },
        ],
      });
      // Simulate Chrome/Android wiping results[0] down to just "25" (and then "25 000")
      instances[baseLenD].onresult?.({
        resultIndex: 0,
        results: [
          {
            isFinal: false,
            length: 1,
            0: { transcript: '25', confidence: 0.9 },
          },
        ],
      });
      instances[baseLenD].onresult?.({
        resultIndex: 0,
        results: [
          {
            isFinal: false,
            length: 1,
            0: { transcript: '25 000', confidence: 0.92 },
          },
        ],
      });
      ctrl?.stop();
    });
    const parsedEnReset = parseDealTranscript(enResetResult, 'en-IN');
    assertEqual(parsedEnReset.total_amount_inr, 25000, 'Buffered reset keeps total 25000');
    assertEqual(parsedEnReset.advance_paid_inr, 5000, 'Buffered reset keeps advance 5000');

    // Direct parser coverage for English variants reported in live testing
    const enExact = parseDealTranscript(
      'work at sharmaji house of hall painting got 5000 advance and the total work is of 25000',
      'en-IN'
    );
    assertEqual(enExact.customer_name, 'Sharmaji', 'Exact EN customer = Sharmaji');
    assertEqual(enExact.total_amount_inr, 25000, 'Exact EN total = 25000');
    assertEqual(enExact.advance_paid_inr, 5000, 'Exact EN advance = 5000');
    assertEqual(enExact.balance_due_inr, 20000, 'Exact EN balance = 20000');

    const enSpaced = parseDealTranscript(
      'work at sharmaji house of hall painting got 5, 000 advance and the total work is of 25 000',
      'en-IN'
    );
    assertEqual(enSpaced.total_amount_inr, 25000, 'Spaced EN thousands 25 000 -> 25000');
    assertEqual(enSpaced.advance_paid_inr, 5000, 'Comma-spaced EN thousands 5, 000 -> 5000');

    const enRsDot = parseDealTranscript(
      'work at sharmaji house of hall painting got Rs.5000 advance and the total work is of Rs.25,000',
      'en-IN'
    );
    assertEqual(enRsDot.total_amount_inr, 25000, 'Glued Rs.25,000 -> 25000');
    assertEqual(enRsDot.advance_paid_inr, 5000, 'Glued Rs.5000 -> 5000');

    const enAdjacentRole = parseDealTranscript(
      'work at Sharmaji house hall painting 5000 advance total 25000',
      'en-IN'
    );
    assertEqual(enAdjacentRole.total_amount_inr, 25000, 'Adjacent "5000 advance total 25000" total = 25000');
    assertEqual(enAdjacentRole.advance_paid_inr, 5000, 'Adjacent "5000 advance total 25000" advance = 5000');
    } finally {
      if (prevNav === undefined) {
        delete (globalThis as { navigator?: unknown }).navigator;
      } else {
        (globalThis as { navigator?: unknown }).navigator = prevNav;
      }
    }
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }

  console.log('ALL 75+ PARSER, RUNTIME SPEECH, PASS A, PASS B, PDF/QR, MARATHI, ENGLISH, VAULT, HYBRID & CRYPTO TESTS PASSED');
})();

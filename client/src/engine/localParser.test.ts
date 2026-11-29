import { applyMidJobUpdate, parseDealTranscript, parseFollowUpAnswer } from './localParser';
import { computeDealHash } from './crypto';
import { computeVaultTotals } from '../components/PdfExport';
import { parseDealHybrid, shouldUseCloudRefinement } from './hybridRouter';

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
  console.log('ALL 33 PARSER, DATE, MARATHI, ENGLISH, VAULT, HYBRID & CRYPTO TESTS PASSED');
})();

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  CheckCircle2,
  FileText,
  MessageCircle,
  Mic,
  Pencil,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { AppLanguage, EngineMode, JobRecord } from '../types/job';
import { formatShortHash } from '../engine/crypto';
import { normalizeText } from '../engine/localParser';
import { getWorkerProfile, saveWorkerProfile } from '../store/vaultDb';
import {
  formatSpeechErrorMessage,
  isSpeechRecognitionSupported,
  playConfirmChime,
  speakText,
  startSpeechRecognition,
  stopSpeaking,
  type SpeechController,
} from '../engine/speech';
import {
  computeVaultTotals,
  exportIncomeProofPdf,
} from '../components/PdfExport';

interface VaultScreenProps {
  jobs: JobRecord[];
  language: AppLanguage;
  engineMode?: EngineMode | null;
  autoQueryNonce?: number;
  onOpenJob: (jobId: string) => void;
}

type FilterMode = 'all' | 'pending';

interface VoiceQueryResult {
  query: string;
  answer: string;
  filter: FilterMode;
}

function getJobDue(job: JobRecord): number {
  return job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);
}

function evaluateVaultQuery(
  rawQuery: string,
  jobs: JobRecord[],
  language: AppLanguage
): VoiceQueryResult {
  const norm = normalizeText(rawQuery);
  const totals = computeVaultTotals(jobs);

  const asksPending =
    /\b(baaki|baki|bakaya|pending|due|unpaid|balance|left|owed|owe|udhar|udhari|milega|lena|bache|remaining)\b/i.test(
      norm
    ) || /बाकी|पेंडिंग|उधार|येणे/.test(rawQuery);

  const asksEarned =
    /\b(kamaya|kamai|earned|earn|income|total|made|collected|received|revenue|kitna\s+mila|mahine|month|aaya|earnings)\b/i.test(
      norm
    ) || /कमाया|कमाई|मिळाले|उत्पन्न/.test(rawQuery);

  if (asksPending && !asksEarned) {
    const pendingInr = totals.pending.toLocaleString('en-IN');
    const answer =
      totals.pending > 0
        ? language === 'mr-IN'
          ? `तुमचे एकूण ${pendingInr} रुपये बाकी आहेत, ${totals.pendingCount} काम प्रलंबित आहे.`
          : language === 'en-IN'
            ? `You have ${pendingInr} rupees pending across ${totals.pendingCount} ${totals.pendingCount === 1 ? 'job' : 'jobs'}.`
            : `Aapka kul ${pendingInr} rupaye baaki hai, ${totals.pendingCount} kaam pending hai.`
        : language === 'mr-IN'
          ? 'कोणतेही पैसे बाकी नाहीत, सर्व बिले पूर्ण झाली आहेत!'
          : language === 'en-IN'
            ? 'All bills are settled with zero rupees pending.'
            : 'Koi paisa baaki nahi hai — sab bills settled hain!';

    return {
      query: rawQuery,
      answer,
      filter: totals.pendingCount > 0 ? 'pending' : 'all',
    };
  }

  const earnedInr = totals.earned.toLocaleString('en-IN');
  const pendingInr = totals.pending.toLocaleString('en-IN');
  const answer =
    language === 'mr-IN'
      ? `या महिन्यात तुम्ही ${earnedInr} रुपये कमावले आहेत, आणि ${pendingInr} रुपये बाकी आहेत.`
      : language === 'en-IN'
        ? `This month you have earned ${earnedInr} rupees, with ${pendingInr} rupees pending.`
        : `Is mahine aapne ${earnedInr} rupaye kamaya hai, aur ${pendingInr} rupaye baaki hai.`;

  return {
    query: rawQuery,
    answer,
    filter: 'all',
  };
}

function buildPaymentReminderText(job: JobRecord): string {
  const due = getJobDue(job);
  const shortHash = formatShortHash(job.sha256_hash);
  const profile = getWorkerProfile();
  const upiId = job.worker_upi || profile.worker_upi;

  return [
    `Namaste${job.customer_name ? ` ${job.customer_name}` : ''}! *BoliPatti Payment Reminder*`,
    '',
    `Hope you are doing well. Here is a gentle reminder for *${job.job_type}*:`,
    `• *Total Deal:* ₹${job.total_amount_inr.toLocaleString('en-IN')}`,
    `• *Advance Paid:* ₹${job.advance_paid_inr.toLocaleString('en-IN')}`,
    `• *Balance Due:* *₹${due.toLocaleString('en-IN')}*`,
    `• *Due Date:* ${job.deadline_date ?? 'As agreed'}`,
    `• *Receipt SHA-256:* \`${shortHash}\``,
    '',
    `Kripya ₹${due.toLocaleString('en-IN')} UPI (*${upiId}*) par bhej dein.`,
    '_(Kindly pay the remaining balance via UPI when convenient. Thank you!)_',
  ].join('\n');
}

export function VaultScreen({
  jobs,
  language,
  engineMode = null,
  autoQueryNonce = 0,
  onOpenJob,
}: VaultScreenProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [showQueryBar, setShowQueryBar] = useState(false);
  const [queryDraft, setQueryDraft] = useState('');
  const [queryResult, setQueryResult] = useState<VoiceQueryResult | null>(null);
  const [pdfNotice, setPdfNotice] = useState<string | null>(null);
  const [workerProfile, setWorkerProfile] = useState(() => getWorkerProfile());
  const [editingProfile, setEditingProfile] = useState(false);
  const [workerNameInput, setWorkerNameInput] = useState(workerProfile.worker_name);
  const [workerUpiInput, setWorkerUpiInput] = useState(workerProfile.worker_upi);

  const speechCtrlRef = useRef<SpeechController | null>(null);
  const lastAutoNonceRef = useRef(0);

  const totals = computeVaultTotals(jobs);

  const runVaultQuery = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    const res = evaluateVaultQuery(clean, jobs, language);
    setQueryResult(res);
    setFilterMode(res.filter);
    playConfirmChime();
    speakText(res.answer, language);
  };

  // Triggered when user clicks "Ask Earnings" chip from SpeakScreen
  useEffect(() => {
    if (autoQueryNonce > 0 && autoQueryNonce !== lastAutoNonceRef.current) {
      lastAutoNonceRef.current = autoQueryNonce;
      const defaultPrompt =
        totals.pending > 0 ? 'Kitna baaki hai?' : 'Is mahine kitna kamaya?';
      runVaultQuery(defaultPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoQueryNonce]);

  useEffect(() => {
    return () => {
      speechCtrlRef.current?.abort();
      stopSpeaking();
    };
  }, []);

  const handleVoicePillClick = () => {
    if (isListening) {
      speechCtrlRef.current?.stop();
      return;
    }

    stopSpeaking();
    setVoiceError(null);
    setShowQueryBar(true);
    const allowCloudAudio = engineMode === 'hybrid_ai';

    if (!isSpeechRecognitionSupported() && !allowCloudAudio) {
      setVoiceError(formatSpeechErrorMessage('unsupported', allowCloudAudio));
      runVaultQuery('Kitna baaki hai?');
      return;
    }

    speechCtrlRef.current = startSpeechRecognition({
      lang: language,
      continuous: true,
      silenceTimeoutMs: 2500,
      allowCloudAudioFallback: allowCloudAudio,
      onStart: () => setIsListening(true),
      onInterim: (t) => setQueryDraft(t),
      onFinal: (t) => {
        setIsListening(false);
        setVoiceError(null);
        setQueryDraft(t);
        runVaultQuery(t);
      },
      onError: (err) => {
        setIsListening(false);
        if (err !== 'aborted') {
          setVoiceError(formatSpeechErrorMessage(err, allowCloudAudio));
        }
      },
      onEnd: () => setIsListening(false),
    });
  };

  const handleSaveWorkerProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const saved = saveWorkerProfile({
      worker_name: workerNameInput,
      worker_upi: workerUpiInput,
    });
    setWorkerProfile(saved);
    setWorkerNameInput(saved.worker_name);
    setWorkerUpiInput(saved.worker_upi);
    setEditingProfile(false);
    playConfirmChime();
  };

  const handleExportPdf = () => {
    const fileName = exportIncomeProofPdf(jobs, {
      workerName: workerProfile.worker_name,
      upiId: workerProfile.worker_upi,
      periodLabel: 'Nov 2026',
    });
    playConfirmChime();
    setPdfNotice(`Downloaded ${fileName}`);
    window.setTimeout(() => setPdfNotice(null), 3500);
  };

  const handleSendReminder = (e: React.MouseEvent, job: JobRecord) => {
    e.stopPropagation();
    const msg = buildPaymentReminderText(job);
    window.open(
      `https://wa.me/?text=${encodeURIComponent(msg)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const visibleJobs =
    filterMode === 'pending' ? jobs.filter((j) => getJobDue(j) > 0) : jobs;

  return (
    <div className="flex flex-1 flex-col px-4 pb-5 pt-2">
      {/* Header: My Vault + Nov 2026 pill matching 04-vault.png */}
      <div className="flex items-center justify-between px-1">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-bp-navy">
            My Vault
          </h1>
          <button
            type="button"
            onClick={() => setEditingProfile((v) => !v)}
            className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-bp-slate hover:text-bp-navy"
          >
            <span>
              {workerProfile.worker_name} • {workerProfile.worker_upi}
            </span>
            <Pencil className="h-3 w-3 text-bp-emerald" />
          </button>
        </div>
        <span className="rounded-full border border-bp-navy/20 bg-white px-3.5 py-1 text-xs font-semibold text-bp-navy shadow-sm">
          Nov 2026
        </span>
      </div>

      {/* Inline Editable Worker Name & UPI ID */}
      <AnimatePresence>
        {editingProfile && (
          <motion.form
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            onSubmit={handleSaveWorkerProfile}
            className="mt-2.5 overflow-hidden rounded-2xl border border-bp-border bg-white p-3 shadow-sm"
          >
            <p className="text-[11px] font-bold uppercase tracking-wide text-bp-slate">
              Worker Profile (Shown on Receipts &amp; UPI QR)
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <input
                type="text"
                value={workerNameInput}
                onChange={(e) => setWorkerNameInput(e.target.value)}
                placeholder="Your Name"
                className="rounded-xl border border-bp-border bg-bp-cream/60 px-2.5 py-1.5 text-xs font-semibold text-bp-navy focus:border-bp-emerald focus:outline-none"
              />
              <input
                type="text"
                value={workerUpiInput}
                onChange={(e) => setWorkerUpiInput(e.target.value)}
                placeholder="yourname@upi"
                className="rounded-xl border border-bp-border bg-bp-cream/60 px-2.5 py-1.5 text-xs font-semibold text-bp-navy focus:border-bp-emerald focus:outline-none"
              />
            </div>
            <div className="mt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingProfile(false)}
                className="rounded-full px-3 py-1 text-xs font-semibold text-bp-slate"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-full bg-bp-emerald px-3 py-1 text-xs font-semibold text-white"
              >
                <Check className="h-3 w-3" />
                <span>Save</span>
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Deep-Navy (#0F172A) Hero Card */}
      <div className="mt-3 rounded-[24px] bg-[#0F172A] p-5 text-white shadow-xl">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <p className="text-xs font-semibold text-emerald-400">Earned:</p>
            <p className="mt-0.5 text-[27px] font-extrabold leading-tight tracking-tight text-emerald-400">
              ₹{totals.earned.toLocaleString('en-IN')}
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-amber-300">Pending:</p>
            <p className="mt-0.5 text-[27px] font-extrabold leading-tight tracking-tight text-amber-300">
              ₹{totals.pending.toLocaleString('en-IN')}
            </p>
          </div>
        </div>

        {/* Embedded White Voice-Query Pill */}
        <button
          type="button"
          onClick={handleVoicePillClick}
          className="mt-4 flex w-full items-center gap-3 rounded-full bg-white p-1.5 pr-4 text-left shadow-md transition-transform active:scale-[0.99]"
        >
          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${
              isListening ? 'bg-red-500 animate-pulse' : 'bg-bp-emerald'
            }`}
          >
            {isListening ? (
              <Square className="h-3.5 w-3.5 fill-white" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </span>
          <span className="truncate text-sm font-semibold text-bp-navy">
            {isListening
              ? 'Listening... speak your question'
              : 'Ask: “Kitna baaki hai?”'}
          </span>
        </button>

        {/* Quick Query Chips & Input (always accessible when tapped) */}
        <AnimatePresence>
          {showQueryBar && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="mt-3 overflow-hidden"
            >
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => runVaultQuery('Kitna baaki hai?')}
                  className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-amber-200 hover:bg-white/25"
                >
                  Kitna baaki hai?
                </button>
                <button
                  type="button"
                  onClick={() => runVaultQuery('Is mahine kitna kamaya?')}
                  className="rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold text-emerald-200 hover:bg-white/25"
                >
                  Is mahine kitna kamaya?
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setVoiceError(null);
                  runVaultQuery(queryDraft);
                }}
                className="mt-2 flex items-center gap-1.5"
              >
                <input
                  type="text"
                  value={queryDraft}
                  onChange={(e) => setQueryDraft(e.target.value)}
                  placeholder="Type query: kitna baaki hai..."
                  className="min-w-0 flex-1 rounded-full bg-white/10 px-3 py-1.5 text-xs text-white placeholder:text-slate-400 focus:bg-white/15 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Ask earnings query"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-bp-emerald text-white"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </form>
              {voiceError && (
                <p className="mt-2 rounded-xl bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-medium text-amber-200">
                  {voiceError}
                </p>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Spoken Answer Banner */}
      <AnimatePresence>
        {queryResult && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="mt-3 flex items-start justify-between gap-2 rounded-2xl border border-bp-emerald/30 bg-bp-mint px-3.5 py-2.5 text-xs text-bp-mintText"
          >
            <div className="flex items-start gap-2">
              <button
                type="button"
                onClick={() => speakText(queryResult.answer, language)}
                aria-label="Replay answer aloud"
                className="mt-0.5 rounded-full bg-white/70 p-1 text-bp-emerald"
              >
                <Volume2 className="h-3.5 w-3.5" />
              </button>
              <div>
                <p className="font-bold text-bp-navy">
                  “{queryResult.query}”
                </p>
                <p className="mt-0.5 font-medium">{queryResult.answer}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setQueryResult(null);
                setFilterMode('all');
                stopSpeaking();
              }}
              aria-label="Dismiss answer"
              className="rounded-full p-0.5 text-bp-slate hover:text-bp-navy"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Filter Indicator when showing Pending Dues */}
      {filterMode === 'pending' && (
        <div className="mt-2.5 flex items-center justify-between px-1 text-xs">
          <span className="font-semibold text-bp-amberText">
            Showing pending dues ({visibleJobs.length})
          </span>
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className="font-bold text-bp-emerald hover:underline"
          >
            Show All ({jobs.length})
          </button>
        </div>
      )}

      {/* Verified Job List Cards matching 04-vault.png */}
      <div className="mt-3 space-y-2.5">
        {visibleJobs.map((job) => {
          const due = getJobDue(job);
          const isPending = due > 0;

          return (
            <div
              key={job.id}
              role="button"
              tabIndex={0}
              onClick={() => onOpenJob(job.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpenJob(job.id);
                }
              }}
              className="cursor-pointer rounded-2xl border border-bp-border/80 bg-white p-4 shadow-card transition-transform active:scale-[0.99]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-bp-emerald">
                  <CheckCircle2 className="h-4 w-4 fill-bp-emerald text-white" />
                  <span>
                    {job.status === 'client_confirmed'
                      ? 'Client 👍 Verified'
                      : 'Verified'}
                  </span>
                </span>

                {isPending && (
                  <span className="rounded-full bg-[#FDE68A]/80 px-2.5 py-0.5 text-[11px] font-bold text-bp-amberText">
                    ₹{due.toLocaleString('en-IN')} Due
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex items-end justify-between gap-2">
                <div>
                  <h2 className="text-[17px] font-bold leading-snug text-bp-navy">
                    {job.job_type}
                  </h2>
                  {job.customer_name && (
                    <p className="text-xs font-medium text-bp-slate">
                      {job.customer_name}
                    </p>
                  )}
                  <p className="mt-0.5 text-[18px] font-extrabold text-bp-navy">
                    ₹{job.total_amount_inr.toLocaleString('en-IN')}
                  </p>
                </div>

                {isPending ? (
                  <button
                    type="button"
                    onClick={(e) => handleSendReminder(e, job)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-bp-emerald px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-bp-emerald/95"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>Remind</span>
                  </button>
                ) : (
                  <span className="rounded-full bg-bp-mint px-3.5 py-1 text-xs font-semibold text-bp-mintText">
                    Settled
                  </span>
                )}
              </div>
            </div>
          );
        })}

        {visibleJobs.length === 0 && (
          <div className="rounded-2xl border border-bp-border bg-white p-5 text-center text-xs font-medium text-bp-slate">
            No pending dues — all jobs are settled!
          </div>
        )}
      </div>

      {/* PDF Download Feedback */}
      <AnimatePresence>
        {pdfNotice && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            className="mt-3 rounded-xl bg-bp-mint px-3 py-2 text-center text-xs font-semibold text-bp-mintText"
          >
            {pdfNotice}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-width Emerald-Outlined Export Proof-of-Income PDF CTA */}
      <button
        type="button"
        onClick={handleExportPdf}
        className="mt-4 flex w-full items-center justify-center gap-2 rounded-full border-[1.5px] border-bp-emerald bg-white py-3 text-[15px] font-semibold text-bp-emerald shadow-sm transition-colors hover:bg-bp-mint/40 active:scale-[0.99]"
      >
        <FileText className="h-4 w-4" />
        <span>Export Proof-of-Income PDF</span>
      </button>
    </div>
  );
}

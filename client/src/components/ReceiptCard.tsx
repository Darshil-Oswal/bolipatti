import { useEffect, useRef, useState } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Briefcase,
  Calendar,
  Check,
  Copy,
  Cpu,
  Download,
  Hammer,
  IndianRupee,
  Keyboard,
  MessageCircle,
  Mic,
  Package,
  PaintRoller,
  Play,
  Send,
  ShieldCheck,
  Square,
  Wallet,
  Wrench,
  Zap,
} from 'lucide-react';
import type { AppLanguage, JobRecord } from '../types/job';
import { formatShortHash } from '../engine/crypto';
import { exportJobReceiptPdf } from './PdfExport';
import {
  isSpeechRecognitionSupported,
  speakText,
  startSpeechRecognition,
  stopSpeaking,
  type SpeechController,
} from '../engine/speech';

export type ReceiptTab = 'agreement' | 'final_bill' | 'proof';

interface ReceiptCardProps {
  job: JobRecord;
  language: AppLanguage;
  initialTab?: ReceiptTab;
  onBack: () => void;
  onToggleConfirm: (jobId: string) => void;
  onMarkSettled?: (jobId: string) => void;
  onMidJobUpdate: (jobId: string, updateText: string) => void;
  onMarkSent: (jobId: string) => void;
}

const AUDIO_BARS = [0.45, 0.8, 0.55, 1, 0.7, 0.9, 0.5, 0.85, 0.4];

const RECEIPT_LIST_VARIANTS = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.07,
    },
  },
};

const RECEIPT_ROW_VARIANTS = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.2, ease: 'easeOut' },
  },
};

function getTradeIcon(jobType: string) {
  if (/paint/i.test(jobType)) return PaintRoller;
  if (/wir|electr/i.test(jobType)) return Zap;
  if (/plumb|pipe|tap/i.test(jobType)) return Wrench;
  if (/carpent|weld|mason|tile/i.test(jobType)) return Hammer;
  return Briefcase;
}

function formatMaterialLabel(payer: JobRecord['material_payer']): string {
  if (payer === 'client') return 'Client';
  if (payer === 'worker') return 'Worker';
  return 'Pending';
}

function buildAudioSummary(job: JobRecord, language: AppLanguage): string {
  const matHi =
    job.material_payer === 'client'
      ? 'Saman client ka hai.'
      : job.material_payer === 'worker'
        ? 'Saman worker ka hai.'
        : '';
  const matMr =
    job.material_payer === 'client'
      ? 'सामानाचा खर्च मालकाचा आहे.'
      : job.material_payer === 'worker'
        ? 'सामानाचा खर्च माझा आहे.'
        : '';
  const matEn =
    job.material_payer === 'client'
      ? 'Materials are paid by the client.'
      : job.material_payer === 'worker'
        ? 'Materials are included by you.'
        : '';

  if (language === 'mr-IN') {
    return `${job.job_type} कामाचे एकूण बिल ${job.total_amount_inr} रुपये आहे. ${job.advance_paid_inr} रुपये अॅडव्हान्स मिळाले असून, ${job.balance_due_inr} रुपये बाकी आहेत. ${matMr} काम ${job.deadline_date ?? 'ठरलेल्या वेळेत'} पूर्ण होईल.`;
  }
  if (language === 'en-IN') {
    return `For ${job.job_type}, the total bill is ${job.total_amount_inr} rupees. Advance received is ${job.advance_paid_inr} rupees, leaving a balance of ${job.balance_due_inr} rupees. ${matEn} Due by ${job.deadline_date ?? 'the agreed date'}.`;
  }
  return `${job.job_type} ka kul bill ${job.total_amount_inr} rupaye hai. Advance ${job.advance_paid_inr} rupaye mila, baaki ${job.balance_due_inr} rupaye bacha hai. ${matHi} Kaam ${job.deadline_date ?? 'tay samay'} tak poora hoga.`;
}

function buildWhatsAppMessage(job: JobRecord): string {
  const shortHash = formatShortHash(job.sha256_hash);
  const addendumsTotal = job.addendums.reduce((sum, a) => sum + a.amount_inr, 0);
  const baseAmount = Math.max(0, job.total_amount_inr - addendumsTotal);
  const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);

  const lines: string[] = [
    'Namaste! *BoliPatti Verified Work Receipt & Bill*',
    '',
    'Thank you for choosing us. Here are the confirmed details for your work:',
    '',
    `*Work:* ${job.job_type}`,
  ];

  if (job.addendums.length > 0) {
    lines.push(`*Agreed Base:* ₹${baseAmount.toLocaleString('en-IN')}`);
    lines.push('*Extra Work Added:*');
    for (const a of job.addendums) {
      lines.push(`  • ${a.description}: +₹${a.amount_inr.toLocaleString('en-IN')}`);
    }
  }

  lines.push(
    `*Total Bill:* ₹${job.total_amount_inr.toLocaleString('en-IN')}`,
    `*Advance Received:* ₹${job.advance_paid_inr.toLocaleString('en-IN')}`,
    due === 0
      ? '*Balance Due:* *₹0 (Paid in Full)*'
      : `*Balance Due:* *₹${due.toLocaleString('en-IN')}*`,
    `*Materials:* ${formatMaterialLabel(job.material_payer)}`,
    `*Completion / Due Date:* ${job.deadline_date ?? 'As agreed'}`,
    '',
    '*UPI Payment Handle:* worker@upi',
    `*Digital Proof (SHA-256):* \`${shortHash}\``,
    '',
    'I have attached the official PDF receipt for your records.',
    'Kripya confirm karne ke liye *OK* ya *YES* reply karein.',
    '_(Please reply *OK* or *YES* to confirm this bill — Dhanyavaad!)_'
  );

  return lines.join('\n');
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function ReceiptCard({
  job,
  language,
  initialTab = 'final_bill',
  onBack,
  onToggleConfirm,
  onMarkSettled,
  onMidJobUpdate,
  onMarkSent,
}: ReceiptCardProps) {
  const [activeTab, setActiveTab] = useState<ReceiptTab>(initialTab);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);
  const [showMidJobBar, setShowMidJobBar] = useState(false);
  const [midJobInput, setMidJobInput] = useState('');
  const [isListeningUpdate, setIsListeningUpdate] = useState(false);
  const [flashAmounts, setFlashAmounts] = useState(false);
  const [shareNotice, setShareNotice] = useState<string | null>(null);

  const audioTimerRef = useRef<number | null>(null);
  const audioPollRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const speechCtrlRef = useRef<SpeechController | null>(null);
  const prevJobAmountsRef = useRef({
    id: job.id,
    total: job.total_amount_inr,
    advance: job.advance_paid_inr,
  });

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, job.id]);

  useEffect(() => {
    const prev = prevJobAmountsRef.current;
    if (
      prev.id === job.id &&
      (prev.total !== job.total_amount_inr ||
        prev.advance !== job.advance_paid_inr)
    ) {
      setFlashAmounts(true);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => {
        setFlashAmounts(false);
      }, 950);
    }
    prevJobAmountsRef.current = {
      id: job.id,
      total: job.total_amount_inr,
      advance: job.advance_paid_inr,
    };
  }, [job.id, job.total_amount_inr, job.advance_paid_inr]);

  const clearAudioTimers = () => {
    if (audioTimerRef.current) {
      window.clearTimeout(audioTimerRef.current);
      audioTimerRef.current = null;
    }
    if (audioPollRef.current) {
      window.clearInterval(audioPollRef.current);
      audioPollRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      clearAudioTimers();
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      speechCtrlRef.current?.abort();
      stopSpeaking();
    };
  }, []);

  const TradeIcon = getTradeIcon(job.job_type);
  const addendumsTotal = job.addendums.reduce((sum, a) => sum + a.amount_inr, 0);
  const baseAgreedTotal = Math.max(0, job.total_amount_inr - addendumsTotal);
  const shortHash = formatShortHash(job.sha256_hash);
  const upiUri = `upi://pay?pa=worker@upi&pn=BoliPatti&am=${job.balance_due_inr}&cu=INR`;

  const isConfirmed = job.status === 'client_confirmed' || job.status === 'settled';

  const handleToggleAudio = () => {
    if (isPlayingAudio) {
      clearAudioTimers();
      stopSpeaking();
      setIsPlayingAudio(false);
      return;
    }

    clearAudioTimers();
    const summary = buildAudioSummary(job, language);
    setIsPlayingAudio(true);

    let speechHasStarted = false;
    const stopPlaybackUi = () => {
      clearAudioTimers();
      setIsPlayingAudio(false);
    };

    speakText(summary, language, {
      onStart: () => {
        speechHasStarted = true;
      },
      onEnd: stopPlaybackUi,
    });

    // Fallback watcher in case a browser speech engine drops the `onend` event
    const startedAt = Date.now();
    audioPollRef.current = window.setInterval(() => {
      const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
      const elapsed = Date.now() - startedAt;
      if (synth) {
        if (synth.speaking || synth.pending) {
          speechHasStarted = true;
        } else if ((speechHasStarted && elapsed > 600) || elapsed > 3000) {
          stopPlaybackUi();
        }
      } else if (elapsed > 10000) {
        stopPlaybackUi();
      }
    }, 350);

    // Safety cap after 30s
    audioTimerRef.current = window.setTimeout(stopPlaybackUi, 30000);
  };

  const handleCopyHash = async () => {
    if (!job.sha256_hash) return;
    try {
      await navigator.clipboard.writeText(job.sha256_hash);
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      // Clipboard may be blocked in non-HTTPS contexts
    }
  };

  const triggerBlobDownload = (blob: Blob, fileName: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleDownloadPdfOnly = () => {
    const { fileName, blob } = exportJobReceiptPdf(job, { saveToDisk: false });
    triggerBlobDownload(blob, fileName);
    setShareNotice(`Saved "${fileName}" — attach it in WhatsApp!`);
  };

  const handleSendWhatsApp = async () => {
    const text = buildWhatsAppMessage(job);
    const { fileName, blob } = exportJobReceiptPdf(job, { saveToDisk: false });
    const pdfFile = new File([blob], fileName, { type: 'application/pdf' });

    onMarkSent(job.id);

    // On mobile browsers supporting Web Share Level 2 files, send PDF + message together
    const isMobile =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    if (
      isMobile &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [pdfFile] })
    ) {
      try {
        await navigator.share({
          files: [pdfFile],
          title: `${job.job_type} — BoliPatti Receipt`,
          text,
        });
        setShareNotice(`Shared "${fileName}" with message!`);
        return;
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') {
          return;
        }
      }
    }

    // Desktop / fallback: download Receipt PDF + copy message + open WhatsApp chat
    triggerBlobDownload(blob, fileName);
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // Clipboard optional
    }

    const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    setShareNotice(
      `PDF "${fileName}" downloaded & WhatsApp opened — attach or drag the PDF into the chat!`
    );
  };

  const handleMidJobMic = () => {
    if (isListeningUpdate) {
      speechCtrlRef.current?.stop();
      setIsListeningUpdate(false);
      return;
    }

    if (!isSpeechRecognitionSupported()) {
      setShowMidJobBar(true);
      return;
    }

    speechCtrlRef.current = startSpeechRecognition({
      lang: language,
      continuous: false,
      onStart: () => setIsListeningUpdate(true),
      onInterim: (t) => setMidJobInput(t),
      onFinal: (t) => {
        setIsListeningUpdate(false);
        setMidJobInput('');
        setShowMidJobBar(false);
        onMidJobUpdate(job.id, t);
        setActiveTab('final_bill');
      },
      onError: () => {
        setIsListeningUpdate(false);
        setShowMidJobBar(true);
      },
      onEnd: () => setIsListeningUpdate(false),
    });
  };

  const handleMidJobSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!midJobInput.trim()) return;
    onMidJobUpdate(job.id, midJobInput.trim());
    setMidJobInput('');
    setShowMidJobBar(false);
    setActiveTab('final_bill');
  };

  const tabs: { id: ReceiptTab; label: string }[] = [
    { id: 'agreement', label: 'Agreement' },
    { id: 'final_bill', label: 'Final Bill' },
    { id: 'proof', label: 'Proof' },
  ];

  return (
    <div className="flex flex-1 flex-col px-4 pb-5 pt-1">
      {/* Receipt Sub-Header matching 03-receipt.png */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-full py-1 pr-2 text-sm font-bold text-bp-navy transition-colors hover:text-bp-emerald"
        >
          <ArrowLeft className="h-4 w-4 stroke-[2.4]" />
          <span>Job Receipt</span>
        </button>

        <motion.button
          key={isConfirmed ? 'confirmed' : 'sent'}
          type="button"
          onClick={() => onToggleConfirm(job.id)}
          initial={isConfirmed ? { scale: 0.78, opacity: 0.75 } : false}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 500, damping: 18 }}
          whileTap={{ scale: 0.94 }}
          title="Tap to simulate homeowner WhatsApp 👍 confirmation"
          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
            isConfirmed
              ? 'bg-bp-mint text-bp-mintText'
              : 'bg-bp-amberBg text-bp-amberText'
          }`}
        >
          <span>
            {isConfirmed ? 'Client 👍 Confirmed' : 'Sent on WhatsApp'}
          </span>
        </motion.button>
      </div>

      {/* Main Title */}
      <h1 className="mt-2.5 text-center text-[20px] font-bold tracking-tight text-bp-navy">
        Job Receipt &amp; Final Bill
      </h1>

      {/* Animated 3-Tab Segmented Switcher */}
      <LayoutGroup id={`receipt-tabs-${job.id}`}>
        <div className="mt-3 grid grid-cols-3 rounded-full border border-bp-border bg-white p-1 shadow-sm">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative rounded-full py-1.5 text-xs font-semibold transition-colors ${
                  active ? 'text-white' : 'text-bp-navy/80 hover:text-bp-navy'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="receiptTabPill"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-full bg-bp-emerald shadow-sm"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>

      {/* Tactile Notched White Ticket Card */}
      <div className="relative mt-3.5 overflow-hidden rounded-2xl border border-bp-border/80 bg-white shadow-card">
        {/* Top perforated edge dots */}
        <div
          aria-hidden="true"
          className="h-2 w-full bg-[radial-gradient(circle_at_8px_0,#F7F6F2_4px,transparent_4.5px)] bg-[length:16px_8px]"
        />

        {activeTab === 'agreement' && (
          <div className="px-4 pb-4 pt-2">
            <motion.div
              key={`${job.id}-agreement`}
              variants={RECEIPT_LIST_VARIANTS}
              initial="hidden"
              animate="visible"
              className="divide-y divide-bp-border/60 text-sm"
            >
              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center gap-3 py-2.5">
                <TradeIcon className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-semibold text-bp-navy">{job.job_type}</span>
              </motion.div>
              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center gap-3 py-2.5">
                <IndianRupee className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-medium text-bp-navy">
                  Agreed Base:{' '}
                  <strong className="font-bold">
                    ₹{baseAgreedTotal.toLocaleString('en-IN')}
                  </strong>
                </span>
              </motion.div>
              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center gap-3 py-2.5">
                <Wallet className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-medium text-bp-navy">
                  Advance:{' '}
                  <strong className="text-bp-emerald">
                    ₹{job.advance_paid_inr.toLocaleString('en-IN')}
                  </strong>{' '}
                  <span className="text-bp-border">|</span> Balance:{' '}
                  <strong className="text-bp-emerald">
                    ₹{job.balance_due_inr.toLocaleString('en-IN')}
                  </strong>
                </span>
              </motion.div>
              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center gap-3 py-2.5">
                <Package className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-medium text-bp-navy">
                  Materials:{' '}
                  <strong>{formatMaterialLabel(job.material_payer)}</strong>
                </span>
              </motion.div>
              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center gap-3 py-2.5">
                <Calendar className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-medium text-bp-navy">
                  Due: <strong>{job.deadline_date ?? 'TBD'}</strong>
                </span>
              </motion.div>
            </motion.div>

            <div className="mt-3 flex items-center justify-between rounded-xl bg-bp-cream px-3 py-2 text-xs font-medium text-bp-slate">
              <span className="inline-flex items-center gap-1.5 text-bp-navy">
                <ShieldCheck className="h-4 w-4 text-bp-emerald" />
                Original Deal Locked
              </span>
              <span>{formatTime(job.created_at)}</span>
            </div>
          </div>
        )}

        {activeTab === 'final_bill' && (
          <div>
            <motion.div
              key={`${job.id}-final-bill`}
              variants={RECEIPT_LIST_VARIANTS}
              initial="hidden"
              animate="visible"
              className="divide-y divide-bp-border/60 px-4 pt-1 text-sm"
            >
              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center gap-3 py-2.5">
                <TradeIcon className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-semibold text-bp-navy">{job.job_type}</span>
              </motion.div>

              <motion.div
                variants={RECEIPT_ROW_VARIANTS}
                animate={
                  flashAmounts
                    ? { backgroundColor: ['#FEF3C7', '#A7F3D0', '#FFFFFF'] }
                    : { backgroundColor: '#FFFFFF' }
                }
                transition={{ duration: 0.9, ease: 'easeOut' }}
                className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5"
              >
                <IndianRupee className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-medium text-bp-navy">
                  Total:{' '}
                  <strong className="font-bold">
                    ₹{job.total_amount_inr.toLocaleString('en-IN')}
                  </strong>
                </span>
              </motion.div>

              <motion.div
                variants={RECEIPT_ROW_VARIANTS}
                animate={
                  flashAmounts
                    ? { backgroundColor: ['#FEF3C7', '#A7F3D0', '#FFFFFF'] }
                    : { backgroundColor: '#FFFFFF' }
                }
                transition={{ duration: 0.9, ease: 'easeOut' }}
                className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2.5"
              >
                <Wallet className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-medium text-bp-navy">
                  Advance:{' '}
                  <strong className="text-bp-emerald">
                    ₹{job.advance_paid_inr.toLocaleString('en-IN')}
                  </strong>{' '}
                  <span className="text-bp-border">|</span> Balance:{' '}
                  <strong className="text-bp-emerald">
                    ₹{job.balance_due_inr.toLocaleString('en-IN')}
                  </strong>
                </span>
              </motion.div>

              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center gap-3 py-2.5">
                <Package className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-medium text-bp-navy">
                  Materials:{' '}
                  <strong>{formatMaterialLabel(job.material_payer)}</strong>
                </span>
              </motion.div>

              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center gap-3 py-2.5">
                <Calendar className="h-5 w-5 shrink-0 text-bp-navy/80" />
                <span className="font-medium text-bp-navy">
                  Due: <strong>{job.deadline_date ?? 'TBD'}</strong>
                </span>
              </motion.div>
            </motion.div>

            {/* Itemized Mid-Job Addendums when present */}
            {job.addendums.length > 0 && (
              <div className="mx-4 mt-2 rounded-xl border border-bp-amberSoft/70 bg-bp-amberBg/60 px-3 py-2 text-xs">
                <p className="font-bold text-bp-amberText">
                  Mid-Job Addendums (Base ₹{baseAgreedTotal.toLocaleString('en-IN')})
                </p>
                <ul className="mt-1 space-y-0.5 text-bp-navy">
                  {job.addendums.map((item, idx) => (
                    <li key={`${item.timestamp}-${idx}`} className="flex justify-between">
                      <span>+ {item.description}</span>
                      <span className="font-semibold">
                        +₹{item.amount_inr.toLocaleString('en-IN')}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Ticket Side Cutouts + Dashed Divider */}
            <div className="relative my-3 flex items-center">
              <span
                aria-hidden="true"
                className="-ml-2.5 h-5 w-5 rounded-full border border-bp-border/80 bg-bp-cream"
              />
              <div className="mx-1 flex-1 border-t border-dashed border-bp-border" />
              <span
                aria-hidden="true"
                className="-mr-2.5 h-5 w-5 rounded-full border border-bp-border/80 bg-bp-cream"
              />
            </div>

            {/* 10s Audio Summary + Live Scannable UPI QR */}
            <div className="flex items-center justify-between gap-3 px-4 pb-3">
              <button
                type="button"
                onClick={handleToggleAudio}
                className="flex flex-1 items-center gap-2.5 rounded-2xl bg-bp-mint/90 p-2.5 text-left transition-colors hover:bg-bp-mint"
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-bp-emerald text-white shadow-sm">
                  {isPlayingAudio ? (
                    <Square className="h-4 w-4 fill-white" />
                  ) : (
                    <Play className="ml-0.5 h-4 w-4 fill-white" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-bp-navy">
                    10s Audio Summary
                  </p>
                  <div className="mt-1.5 flex h-4 items-center gap-[3px]">
                    {AUDIO_BARS.map((ratio, idx) => (
                      <motion.span
                        key={idx}
                        className="w-[2.5px] rounded-full bg-bp-emerald"
                        animate={
                          isPlayingAudio
                            ? {
                                height: [
                                  `${Math.round(ratio * 7)}px`,
                                  `${Math.round(ratio * 16)}px`,
                                  `${Math.round(ratio * 6)}px`,
                                ],
                              }
                            : { height: `${Math.round(ratio * 14)}px` }
                        }
                        transition={
                          isPlayingAudio
                            ? {
                                duration: 0.55,
                                repeat: Infinity,
                                delay: idx * 0.07,
                              }
                            : { duration: 0.2 }
                        }
                      />
                    ))}
                  </div>
                </div>
              </button>

              <div className="flex shrink-0 flex-col items-center">
                <span className="mb-1 text-[10px] font-bold uppercase tracking-wide text-bp-slate">
                  UPI QR
                </span>
                <div className="rounded-lg border border-bp-border bg-white p-1">
                  <QRCodeSVG
                    value={upiUri}
                    size={72}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#0D1B2A"
                  />
                </div>
                <span className="mt-1 text-[11px] font-bold text-bp-navy">
                  {job.balance_due_inr > 0
                    ? `Pay ₹${job.balance_due_inr.toLocaleString('en-IN')}`
                    : 'Paid ✓'}
                </span>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'proof' && (
          <div className="space-y-3 px-4 pb-4 pt-2 text-xs">
            <div className="rounded-xl border border-bp-border bg-bp-cream/70 p-3">
              <div className="flex items-center justify-between">
                <span className="font-bold uppercase tracking-wider text-bp-slate">
                  Full SHA-256 Digest
                </span>
                <button
                  type="button"
                  onClick={handleCopyHash}
                  className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-bp-navy shadow-sm"
                >
                  {copiedHash ? (
                    <>
                      <Check className="h-3 w-3 text-bp-emerald" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              <p className="mt-1.5 break-all font-mono text-[11px] leading-relaxed text-bp-navy">
                {job.sha256_hash ?? 'Pending hash lock'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-bp-border/80 bg-white p-2.5">
                <span className="text-[10px] font-semibold uppercase text-bp-slate">
                  Engine Used
                </span>
                <p className="mt-0.5 flex items-center gap-1 font-bold text-bp-navy">
                  <Cpu className="h-3.5 w-3.5 text-bp-emerald" />
                  <span>
                    {job.engine_used === 'hybrid_ai' ? 'Hybrid AI' : 'Local Mode'}
                  </span>
                </p>
              </div>
              <div className="rounded-xl border border-bp-border/80 bg-white p-2.5">
                <span className="text-[10px] font-semibold uppercase text-bp-slate">
                  Last Updated
                </span>
                <p className="mt-0.5 font-bold text-bp-navy">
                  {formatTime(job.updated_at)}
                </p>
              </div>
            </div>

            <div className="rounded-xl border border-bp-border/80 bg-white p-3">
              <p className="font-bold text-bp-navy">Itemized History Log</p>
              <ul className="mt-2 space-y-1.5 text-bp-slate">
                <li className="flex items-center justify-between">
                  <span>• Agreement Locked (₹{baseAgreedTotal.toLocaleString('en-IN')})</span>
                  <span>{formatTime(job.created_at)}</span>
                </li>
                {job.addendums.map((add, i) => (
                  <li
                    key={`${add.timestamp}-${i}`}
                    className="flex items-center justify-between text-bp-navy"
                  >
                    <span>
                      • Extra: {add.description} (+₹{add.amount_inr.toLocaleString('en-IN')})
                    </span>
                    <span>{formatTime(add.timestamp)}</span>
                  </li>
                ))}
                {isConfirmed && (
                  <li className="flex items-center justify-between font-semibold text-bp-emerald">
                    <span>• Client 👍 Confirmed</span>
                    <span>{formatTime(job.updated_at)}</span>
                  </li>
                )}
              </ul>
            </div>
          </div>
        )}

        {/* Bottom perforated edge dots */}
        <div
          aria-hidden="true"
          className="h-2 w-full bg-[radial-gradient(circle_at_8px_8px,#F7F6F2_4px,transparent_4.5px)] bg-[length:16px_8px]"
        />
      </div>

      {/* Monospace SHA-256 Line matching 03-receipt.png */}
      <p className="mt-2.5 text-center font-mono text-xs font-medium tracking-wide text-bp-slate">
        SHA-256: {shortHash}
      </p>

      {/* Mid-Job Voice Kharchi / Extra Work Bar */}
      <div className="mt-2.5">
        {isListeningUpdate && (
          <div className="mb-2 flex items-center justify-center gap-2 rounded-xl border border-bp-emerald/30 bg-bp-mint/70 px-3 py-1.5 text-xs font-medium text-bp-mintText">
            <span className="h-2 w-2 animate-ping rounded-full bg-red-500" />
            <span>
              {midJobInput
                ? `Heard: “${midJobInput}”`
                : 'Listening... say e.g. “500 kharchi mili” or “600 extra balcony”'}
            </span>
          </div>
        )}

        {!showMidJobBar ? (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={handleMidJobMic}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold shadow-sm transition-all active:scale-95 ${
                isListeningUpdate
                  ? 'bg-red-500 text-white'
                  : 'border border-bp-emerald/40 bg-white text-bp-navy hover:bg-bp-mint/40'
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full ${
                  isListeningUpdate
                    ? 'bg-white/20 text-white'
                    : 'bg-bp-emerald text-white'
                }`}
              >
                {isListeningUpdate ? (
                  <Square className="h-2.5 w-2.5 fill-white" />
                ) : (
                  <Mic className="h-3 w-3" />
                )}
              </span>
              <span>
                {isListeningUpdate ? 'Stop Listening' : 'Speak Kharchi / Extra Work'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowMidJobBar(true)}
              aria-label="Type additional kharchi or extra work"
              className="inline-flex items-center gap-1 rounded-full border border-bp-border bg-white px-3 py-2 text-xs font-semibold text-bp-slate shadow-sm hover:text-bp-navy"
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>Type</span>
            </button>

            {onMarkSettled && job.balance_due_inr > 0 && job.status !== 'settled' && (
              <button
                type="button"
                onClick={() => onMarkSettled(job.id)}
                className="inline-flex items-center gap-1 rounded-full bg-bp-mint px-3 py-2 text-xs font-semibold text-bp-mintText hover:bg-bp-mint/80"
              >
                <Check className="h-3 w-3" />
                <span>Mark Settled</span>
              </button>
            )}
          </div>
        ) : (
          <form
            onSubmit={handleMidJobSubmit}
            className="rounded-2xl border border-bp-border bg-white p-2.5 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleMidJobMic}
                aria-label="Speak mid-job update"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white ${
                  isListeningUpdate ? 'bg-red-500 animate-pulse' : 'bg-bp-emerald'
                }`}
              >
                {isListeningUpdate ? (
                  <Square className="h-3.5 w-3.5 fill-white" />
                ) : (
                  <Mic className="h-4 w-4" />
                )}
              </button>
              <input
                type="text"
                value={midJobInput}
                onChange={(e) => setMidJobInput(e.target.value)}
                placeholder="e.g. 500 kharchi mili aur 600 extra balcony"
                className="min-w-0 flex-1 rounded-xl border border-bp-border bg-bp-cream/60 px-2.5 py-1.5 text-xs text-bp-navy focus:border-bp-emerald focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Apply update"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-bp-navy text-white"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="mt-1.5 flex items-center justify-between px-1">
              <span className="text-[11px] text-bp-slate">
                Speak or type additional kharchi / extra work
              </span>
              <button
                type="button"
                onClick={() => setShowMidJobBar(false)}
                className="text-[11px] font-semibold text-bp-slate hover:text-bp-navy"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>

      {shareNotice && (
        <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-bp-emerald/30 bg-bp-mint/70 px-3 py-2 text-[11px] font-medium text-bp-mintText">
          <span>{shareNotice}</span>
          <button
            type="button"
            onClick={handleDownloadPdfOnly}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-bp-navy shadow-sm"
          >
            <Download className="h-3 w-3 text-bp-emerald" />
            <span>PDF</span>
          </button>
        </div>
      )}

      {/* Full-width Emerald Send on WhatsApp + PDF CTA */}
      <div className="mt-3 flex items-center gap-2">
        <button
          type="button"
          onClick={handleDownloadPdfOnly}
          title="Download Client Receipt PDF"
          aria-label="Download Client Receipt PDF"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-bp-emerald bg-white text-bp-emerald shadow-sm transition-colors hover:bg-bp-mint/40 active:scale-95"
        >
          <Download className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => void handleSendWhatsApp()}
          className="flex flex-1 items-center justify-center gap-2 rounded-full bg-bp-emerald py-3.5 text-[15px] font-semibold text-white shadow-card transition-colors hover:bg-bp-emerald/95 active:scale-[0.99]"
        >
          <MessageCircle className="h-4 w-4" />
          <span>Send PDF &amp; Message on WhatsApp</span>
        </button>
      </div>
    </div>
  );
}

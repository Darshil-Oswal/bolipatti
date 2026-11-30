import { useEffect, useRef, useState } from 'react';
import { LayoutGroup, motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileText,
  Hammer,
  ImagePlus,
  IndianRupee,
  MessageCircle,
  Mic,
  Package,
  PaintRoller,
  Pencil,
  Play,
  Plus,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  User,
  Wallet,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  getBaseTotalInr,
  sumMaterials,
  type AppLanguage,
  type EngineMode,
  type JobRecord,
  type MaterialItem,
  type MaterialPayer,
  type ProofPhoto,
} from '../types/job';
import { formatShortHash } from '../engine/crypto';
import { parseSingleMaterialText } from '../engine/localParser';
import { compressPhotoToDataUrl, generateSampleWorkPhotoDataUrl } from '../engine/proofPhotos';
import { getWorkerProfile } from '../store/vaultDb';
import {
  exportAgreementPdf,
  exportFinalBillPdf,
  exportProofOfWorkPdf,
} from './PdfExport';
import {
  formatSpeechErrorMessage,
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
  engineMode?: EngineMode | null;
  initialTab?: ReceiptTab;
  onBack: () => void;
  onToggleConfirm: (jobId: string) => void;
  onMarkSettled?: (jobId: string) => void;
  onMidJobUpdate: (
    jobId: string,
    updateText: string,
    intentHint?: 'auto' | 'extra' | 'kharchi'
  ) => void;
  onUpdateCustomer?: (jobId: string, customerName: string) => void;
  onUpdateWorker?: (jobId: string, workerName: string, workerUpi: string) => void;
  onAddMaterial?: (
    jobId: string,
    item: MaterialItem,
    payerOverride?: MaterialPayer
  ) => void;
  onRemoveMaterial?: (jobId: string, index: number) => void;
  onChangeMaterialPayer?: (jobId: string, payer: MaterialPayer) => void;
  onAddProofPhoto?: (jobId: string, photo: ProofPhoto) => void;
  onUpdateProofPhoto?: (
    jobId: string,
    photoId: string,
    updates: Partial<Pick<ProofPhoto, 'caption' | 'tag'>>
  ) => void;
  onRemoveProofPhoto?: (jobId: string, photoId: string) => void;
  onMarkSent: (jobId: string) => void;
}

const AUDIO_BARS = [0.45, 0.8, 0.55, 1, 0.7, 0.9, 0.5, 0.85, 0.4];

const RECEIPT_LIST_VARIANTS = {
  hidden: {},
  visible: {
    transition: {
      staggerChildren: 0.06,
    },
  },
};

const RECEIPT_ROW_VARIANTS = {
  hidden: { opacity: 0, y: 8 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.18, ease: 'easeOut' },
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
  if (payer === 'client') return 'Client Supplies';
  if (payer === 'worker_reimbursed') return 'Worker (Billed Extra)';
  if (payer === 'worker') return 'Worker Included';
  return 'To be decided';
}

function getInitialAdvance(job: JobRecord): number {
  const log = job.advances_log ?? [];
  if (log.length > 0) {
    return /initial/i.test(log[0].note) ? Math.max(0, log[0].amount_inr) : 0;
  }
  return Math.max(0, job.advance_paid_inr);
}

function buildAudioSummary(job: JobRecord, language: AppLanguage): string {
  const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);
  const matHi =
    job.material_payer === 'client'
      ? 'Saman client ka hai.'
      : job.material_payer === 'worker' || job.material_payer === 'worker_reimbursed'
        ? 'Saman worker ka hai.'
        : '';
  const matMr =
    job.material_payer === 'client'
      ? 'सामानाचा खर्च मालकाचा आहे.'
      : job.material_payer === 'worker' || job.material_payer === 'worker_reimbursed'
        ? 'सामानाचा खर्च माझा आहे.'
        : '';
  const matEn =
    job.material_payer === 'client'
      ? 'Materials are supplied by the client.'
      : job.material_payer === 'worker' || job.material_payer === 'worker_reimbursed'
        ? 'Materials are handled by the worker.'
        : '';

  if (language === 'mr-IN') {
    return `${job.job_type} कामाचे एकूण बिल ${job.total_amount_inr} रुपये आहे. ${job.advance_paid_inr} रुपये अॅडव्हान्स मिळाले असून, ${due} रुपये बाकी आहेत. ${matMr} काम ${job.deadline_date ?? 'ठरलेल्या वेळेत'} पूर्ण होईल.`;
  }
  if (language === 'en-IN') {
    return `For ${job.job_type}, the total bill is ${job.total_amount_inr} rupees. Advance received is ${job.advance_paid_inr} rupees, leaving a balance of ${due} rupees. ${matEn} Due by ${job.deadline_date ?? 'the agreed date'}.`;
  }
  return `${job.job_type} ka kul bill ${job.total_amount_inr} rupaye hai. Advance ${job.advance_paid_inr} rupaye mila, baaki ${due} rupaye bacha hai. ${matHi} Kaam ${job.deadline_date ?? 'tay samay'} tak poora hoga.`;
}

function buildWhatsAppMessage(job: JobRecord, docLabel = 'Work Receipt & Final Bill'): string {
  const profile = getWorkerProfile();
  const workerName = job.worker_name || profile.worker_name;
  const workerUpi = (job.worker_upi || profile.worker_upi || 'bolipatti.demo@upi').trim();
  const shortHash = formatShortHash(job.sha256_hash);
  const baseAmount = getBaseTotalInr(job);
  const materialsTotal = sumMaterials(job.materials_list);
  const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);

  const lines: string[] = [
    `Namaste${job.customer_name ? ` ${job.customer_name}` : ''}! *BoliPatti Verified ${docLabel}*`,
    '',
    `From: *${workerName}*`,
    'Here are the verified details for your work:',
    '',
    `*Work:* ${job.job_type}`,
  ];

  if (job.addendums.length > 0 || (job.material_payer === 'worker_reimbursed' && materialsTotal > 0)) {
    lines.push(`*Agreed Base:* ₹${baseAmount.toLocaleString('en-IN')}`);
  }
  if (job.addendums.length > 0) {
    lines.push('*Extra Work Added:*');
    for (const a of job.addendums) {
      lines.push(`  • ${a.description}: +₹${a.amount_inr.toLocaleString('en-IN')}`);
    }
  }
  if (job.material_payer === 'worker_reimbursed' && materialsTotal > 0) {
    lines.push(`*Materials (Billed Extra):* +₹${materialsTotal.toLocaleString('en-IN')}`);
  }

  lines.push(
    `*Total Bill:* ₹${job.total_amount_inr.toLocaleString('en-IN')}`,
    `*Payments / Advance Received:* ₹${job.advance_paid_inr.toLocaleString('en-IN')}`,
    due === 0
      ? '*Balance Due:* *₹0 (Paid in Full)*'
      : `*Balance Due:* *₹${due.toLocaleString('en-IN')}*`,
    `*Materials:* ${formatMaterialLabel(job.material_payer)}`,
    `*Target / Due Date:* ${job.deadline_date ?? 'As agreed'}`,
    '',
    `*UPI Payment Handle:* ${workerUpi}`,
    `*Digital Proof (SHA-256):* \`${shortHash}\``,
    '',
    'I have attached the official PDF document for your records.',
    'Kripya confirm karne ke liye *OK* ya *YES* reply karein.',
    '_(Please reply *OK* or *YES* to confirm — Dhanyavaad!)_'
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
  engineMode = null,
  initialTab = 'final_bill',
  onBack,
  onToggleConfirm,
  onMarkSettled,
  onMidJobUpdate,
  onUpdateCustomer,
  onUpdateWorker,
  onAddMaterial,
  onRemoveMaterial,
  onChangeMaterialPayer,
  onAddProofPhoto,
  onUpdateProofPhoto,
  onRemoveProofPhoto,
  onMarkSent,
}: ReceiptCardProps) {
  const [activeTab, setActiveTab] = useState<ReceiptTab>(initialTab);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  // Mid-job Extra Work vs Kharchi composer
  const [composerMode, setComposerMode] = useState<'extra' | 'kharchi' | null>(null);
  const [midJobInput, setMidJobInput] = useState('');
  const [isListeningUpdate, setIsListeningUpdate] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const allowCloudAudio = engineMode === 'hybrid_ai';

  // Material quick-add drawer (Agreement + Final Bill)
  const [showMaterialComposer, setShowMaterialComposer] = useState(false);
  const [matNameInput, setMatNameInput] = useState('');
  const [matCostInput, setMatCostInput] = useState('');
  const [isListeningMaterial, setIsListeningMaterial] = useState(false);

  // Inline Customer & Worker profile editors
  const [editingCustomer, setEditingCustomer] = useState(false);
  const [customerInput, setCustomerInput] = useState(job.customer_name || '');
  const [editingWorker, setEditingWorker] = useState(false);
  const [workerNameInput, setWorkerNameInput] = useState('');
  const [workerUpiInput, setWorkerUpiInput] = useState('');

  // Final Bill QR toggle when settled & PDF generation status
  const [showDemoQrWhenPaid, setShowDemoQrWhenPaid] = useState(false);
  const [busyPdfAction, setBusyPdfAction] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [flashAmounts, setFlashAmounts] = useState(false);

  // Proof photos state
  const [isProcessingPhoto, setIsProcessingPhoto] = useState(false);
  const [listeningPhotoId, setListeningPhotoId] = useState<string | null>(null);

  const audioTimerRef = useRef<number | null>(null);
  const audioPollRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const speechCtrlRef = useRef<SpeechController | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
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
  const profile = getWorkerProfile();
  const workerName = job.worker_name || profile.worker_name;
  const workerUpi = (job.worker_upi || profile.worker_upi || 'bolipatti.demo@upi').trim();
  const baseAgreedTotal = getBaseTotalInr(job);
  const initialAdvance = getInitialAdvance(job);
  const materials = job.materials_list ?? [];
  const materialsTotal = sumMaterials(materials);
  const advancesLog = job.advances_log ?? [];
  const photos = job.proof_photos ?? [];
  const due = job.status === 'settled' ? 0 : Math.max(0, job.balance_due_inr);
  const isSettled = job.status === 'settled' || due === 0;
  const shortHash = formatShortHash(job.sha256_hash);

  const effectiveQrUpi = workerUpi || 'bolipatti.demo@upi';
  const upiUri =
    due > 0
      ? `upi://pay?pa=${encodeURIComponent(effectiveQrUpi)}&pn=${encodeURIComponent(workerName)}&am=${due}&cu=INR`
      : `upi://pay?pa=${encodeURIComponent(effectiveQrUpi)}&pn=${encodeURIComponent(workerName)}&cu=INR`;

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

  const shareOrDownloadPdf = async (
    blob: Blob,
    fileName: string,
    whatsappLabel: string,
    openWhatsAppAfter: boolean
  ) => {
    if (!openWhatsAppAfter) {
      triggerBlobDownload(blob, fileName);
      setShareNotice(`Downloaded "${fileName}" — ready to share!`);
      return;
    }

    const text = buildWhatsAppMessage(job, whatsappLabel);
    const pdfFile = new File([blob], fileName, { type: 'application/pdf' });
    onMarkSent(job.id);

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
          title: `${job.job_type} — BoliPatti ${whatsappLabel}`,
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

    triggerBlobDownload(blob, fileName);
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // Clipboard optional
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    setShareNotice(
      `PDF "${fileName}" downloaded & WhatsApp opened — attach or drag the PDF into chat!`
    );
  };

  const handleAgreementPdf = async (openWhatsApp = false) => {
    setBusyPdfAction('agreement');
    try {
      const { fileName, blob } = exportAgreementPdf(job, { saveToDisk: false });
      await shareOrDownloadPdf(blob, fileName, 'Work Agreement', openWhatsApp);
    } finally {
      setBusyPdfAction(null);
    }
  };

  const handleFinalBillPdf = async (openWhatsApp = false) => {
    setBusyPdfAction('final_bill');
    try {
      const { fileName, blob } = await exportFinalBillPdf(job, { saveToDisk: false });
      await shareOrDownloadPdf(blob, fileName, 'Final Bill', openWhatsApp);
    } finally {
      setBusyPdfAction(null);
    }
  };

  const handleProofPdf = async (openWhatsApp = false) => {
    setBusyPdfAction('proof');
    try {
      const { fileName, blob } = exportProofOfWorkPdf(job, { saveToDisk: false });
      await shareOrDownloadPdf(blob, fileName, 'Proof of Work Report', openWhatsApp);
    } finally {
      setBusyPdfAction(null);
    }
  };

  const openUpdateComposer = (mode: 'extra' | 'kharchi') => {
    setComposerMode(mode);
    setMidJobInput('');
    setVoiceError(null);
  };

  const handleMidJobMic = (modeOverride?: 'extra' | 'kharchi') => {
    const activeMode = modeOverride ?? composerMode ?? 'extra';
    if (isListeningUpdate) {
      speechCtrlRef.current?.stop();
      return;
    }

    stopSpeaking();
    setVoiceError(null);

    if (!isSpeechRecognitionSupported() && !allowCloudAudio) {
      setComposerMode(activeMode);
      setVoiceError(formatSpeechErrorMessage('unsupported', allowCloudAudio));
      return;
    }

    setComposerMode(activeMode);
    speechCtrlRef.current = startSpeechRecognition({
      lang: language,
      continuous: true,
      silenceTimeoutMs: 2500,
      allowCloudAudioFallback: allowCloudAudio,
      onStart: () => setIsListeningUpdate(true),
      onInterim: (t) => setMidJobInput(t),
      onFinal: (t) => {
        setIsListeningUpdate(false);
        setVoiceError(null);
        setMidJobInput('');
        setComposerMode(null);
        onMidJobUpdate(job.id, t, activeMode);
        setActiveTab('final_bill');
      },
      onError: (err) => {
        setIsListeningUpdate(false);
        setComposerMode(activeMode);
        if (err !== 'aborted') {
          setVoiceError(formatSpeechErrorMessage(err, allowCloudAudio));
        }
      },
      onEnd: () => setIsListeningUpdate(false),
    });
  };

  const handleMidJobSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!midJobInput.trim()) return;
    const modeToUse = composerMode ?? 'auto';
    onMidJobUpdate(job.id, midJobInput.trim(), modeToUse);
    setMidJobInput('');
    setVoiceError(null);
    setComposerMode(null);
    setActiveTab('final_bill');
  };

  const handleMaterialMic = () => {
    if (isListeningMaterial) {
      speechCtrlRef.current?.stop();
      return;
    }
    stopSpeaking();
    setVoiceError(null);
    if (!isSpeechRecognitionSupported() && !allowCloudAudio) {
      setVoiceError(formatSpeechErrorMessage('unsupported', allowCloudAudio));
      return;
    }

    speechCtrlRef.current = startSpeechRecognition({
      lang: language,
      continuous: true,
      silenceTimeoutMs: 2500,
      allowCloudAudioFallback: allowCloudAudio,
      onStart: () => setIsListeningMaterial(true),
      onInterim: (t) => {
        const parsed = parseSingleMaterialText(t);
        if (parsed) {
          setMatNameInput(parsed.name);
          setMatCostInput(String(parsed.cost_inr));
        } else {
          setMatNameInput(t);
        }
      },
      onFinal: (t) => {
        setIsListeningMaterial(false);
        setVoiceError(null);
        const parsed = parseSingleMaterialText(t);
        if (parsed) {
          setMatNameInput(parsed.name);
          setMatCostInput(String(parsed.cost_inr));
        } else {
          setMatNameInput(t);
        }
      },
      onError: (err) => {
        setIsListeningMaterial(false);
        if (err !== 'aborted') {
          setVoiceError(formatSpeechErrorMessage(err, allowCloudAudio));
        }
      },
      onEnd: () => setIsListeningMaterial(false),
    });
  };

  const handleMaterialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cost = Math.round(Number(matCostInput) || 0);
    const name = matNameInput.trim();
    if (!name || cost <= 0 || !onAddMaterial) return;
    onAddMaterial(job.id, { name, cost_inr: cost });
    setMatNameInput('');
    setMatCostInput('');
    setShowMaterialComposer(false);
  };

  const handlePhotoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onAddProofPhoto || photos.length >= 4) return;

    setIsProcessingPhoto(true);
    try {
      const dataUrl = await compressPhotoToDataUrl(file, 800, 0.72);
      const nextTag: ProofPhoto['tag'] = photos.length === 0 ? 'before' : 'completed';
      onAddProofPhoto(job.id, {
        id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        dataUrl,
        caption: `${job.job_type} — Site photo #${photos.length + 1}`,
        tag: nextTag,
        timestamp: new Date().toISOString(),
      });
    } catch {
      setShareNotice('Could not read that image file — please choose a JPG/PNG photo.');
    } finally {
      setIsProcessingPhoto(false);
    }
  };

  const handleLoadSamplePhoto = () => {
    if (!onAddProofPhoto || photos.length >= 4) return;
    const stage: ProofPhoto['tag'] =
      photos.length === 0 ? 'completed' : photos.length === 1 ? 'before' : 'during';
    const dataUrl = generateSampleWorkPhotoDataUrl(job.job_type, stage);
    if (!dataUrl) return;
    onAddProofPhoto(job.id, {
      id: `sample-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dataUrl,
      caption:
        stage === 'completed'
          ? `${job.job_type} — Final clean finish verified`
          : stage === 'before'
            ? `${job.job_type} — Before work condition`
            : `${job.job_type} — Mid-work progress check`,
      tag: stage,
      timestamp: new Date().toISOString(),
    });
  };

  const handlePhotoCaptionMic = (photoId: string) => {
    if (listeningPhotoId === photoId) {
      speechCtrlRef.current?.stop();
      return;
    }
    stopSpeaking();
    setVoiceError(null);
    if ((!isSpeechRecognitionSupported() && !allowCloudAudio) || !onUpdateProofPhoto) {
      setVoiceError(formatSpeechErrorMessage('unsupported', allowCloudAudio));
      return;
    }

    speechCtrlRef.current = startSpeechRecognition({
      lang: language,
      continuous: true,
      silenceTimeoutMs: 2500,
      allowCloudAudioFallback: allowCloudAudio,
      onStart: () => setListeningPhotoId(photoId),
      onInterim: (t) => onUpdateProofPhoto(job.id, photoId, { caption: t }),
      onFinal: (t) => {
        setListeningPhotoId(null);
        setVoiceError(null);
        onUpdateProofPhoto(job.id, photoId, { caption: t });
      },
      onError: (err) => {
        setListeningPhotoId(null);
        if (err !== 'aborted') {
          setVoiceError(formatSpeechErrorMessage(err, allowCloudAudio));
        }
      },
      onEnd: () => setListeningPhotoId(null),
    });
  };

  const tabs: { id: ReceiptTab; label: string }[] = [
    { id: 'agreement', label: 'Agreement' },
    { id: 'final_bill', label: 'Final Bill' },
    { id: 'proof', label: 'Proof' },
  ];

  const renderMaterialAdder = () => (
    <form
      onSubmit={handleMaterialSubmit}
      className="mt-2 rounded-xl border border-bp-emerald/40 bg-bp-mint/30 p-2.5 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-bp-navy">Add Material Item</span>
        {(isSpeechRecognitionSupported() || allowCloudAudio) && (
          <button
            type="button"
            onClick={handleMaterialMic}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              isListeningMaterial
                ? 'bg-red-500 text-white'
                : 'bg-white text-bp-emerald shadow-sm'
            }`}
          >
            <Mic className="h-3 w-3" />
            <span>{isListeningMaterial ? 'Listening...' : 'Speak Item'}</span>
          </button>
        )}
      </div>
      <div className="mt-2 flex items-center gap-1.5">
        <input
          type="text"
          value={matNameInput}
          onChange={(e) => setMatNameInput(e.target.value)}
          placeholder="e.g. Asian Paints"
          className="min-w-0 flex-1 rounded-lg border border-bp-border bg-white px-2.5 py-1.5 text-xs text-bp-navy focus:border-bp-emerald focus:outline-none"
        />
        <input
          type="number"
          min="1"
          value={matCostInput}
          onChange={(e) => setMatCostInput(e.target.value)}
          placeholder="₹ Cost"
          className="w-20 rounded-lg border border-bp-border bg-white px-2 py-1.5 text-xs text-bp-navy focus:border-bp-emerald focus:outline-none"
        />
      </div>
      {onChangeMaterialPayer && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {(
            [
              { val: 'worker_reimbursed', label: 'Billed Extra' },
              { val: 'worker', label: 'Included' },
              { val: 'client', label: 'Client Supplies' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.val}
              type="button"
              onClick={() => onChangeMaterialPayer(job.id, opt.val)}
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                job.material_payer === opt.val
                  ? 'bg-bp-navy text-white'
                  : 'bg-white text-bp-slate hover:text-bp-navy'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setShowMaterialComposer(false)}
          className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-bp-slate"
        >
          Cancel
        </button>
        <button
          type="submit"
          className="rounded-full bg-bp-emerald px-3 py-1 text-[11px] font-semibold text-white"
        >
          Add Item
        </button>
      </div>
    </form>
  );

  return (
    <div className="flex flex-1 flex-col px-4 pb-6 pt-1">
      {/* Receipt Sub-Header */}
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
            {job.status === 'settled'
              ? 'Settled & 👍 Confirmed'
              : isConfirmed
                ? 'Client 👍 Confirmed'
                : 'Sent on WhatsApp'}
          </span>
        </motion.button>
      </div>

      {/* Main Title */}
      <h1 className="mt-2.5 text-center text-[20px] font-bold tracking-tight text-bp-navy">
        {activeTab === 'agreement'
          ? 'Work Agreement'
          : activeTab === 'proof'
            ? 'Proof of Work & Audit Vault'
            : 'Job Receipt & Final Bill'}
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
                onClick={() => {
                  setActiveTab(tab.id);
                  setShowMaterialComposer(false);
                }}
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

        {/* =================== 1. AGREEMENT TAB =================== */}
        {activeTab === 'agreement' && (
          <div className="space-y-3 px-4 pb-4 pt-2">
            {/* Header Badge: Agreement Locked + Timestamp */}
            <div className="flex items-center justify-between rounded-xl border border-bp-emerald/25 bg-bp-mint/55 px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-bp-mintText">
                <ShieldCheck className="h-4 w-4 text-bp-emerald" />
                <span>Agreement Locked</span>
              </span>
              <span className="font-medium text-bp-slate">
                {formatTime(job.created_at)}
              </span>
            </div>

            {/* Editable Customer Name & Worker Name/UPI Pills */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-xl border border-bp-border bg-bp-cream/60 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-bp-slate">
                    Customer Name
                  </span>
                  {onUpdateCustomer && !editingCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomerInput(job.customer_name || '');
                        setEditingCustomer(true);
                      }}
                      aria-label="Edit customer name"
                      className="rounded-full p-0.5 text-bp-slate hover:text-bp-navy"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </div>
                {editingCustomer ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onUpdateCustomer?.(job.id, customerInput.trim());
                      setEditingCustomer(false);
                    }}
                    className="mt-1 flex items-center gap-1"
                  >
                    <input
                      type="text"
                      value={customerInput}
                      onChange={(e) => setCustomerInput(e.target.value)}
                      placeholder="e.g. Sharma ji"
                      className="min-w-0 flex-1 rounded-lg border border-bp-border bg-white px-2 py-1 text-xs font-semibold text-bp-navy focus:border-bp-emerald focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="rounded-full bg-bp-emerald px-2 py-1 text-[10px] font-semibold text-white"
                    >
                      Save
                    </button>
                  </form>
                ) : (
                  <p className="mt-0.5 flex items-center gap-1 font-bold text-bp-navy">
                    <User className="h-3.5 w-3.5 text-bp-emerald" />
                    <span className="truncate">
                      {job.customer_name || 'Customer (Tap to add)'}
                    </span>
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-bp-border bg-bp-cream/60 px-3 py-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-bp-slate">
                    Worker / UPI Pill
                  </span>
                  {onUpdateWorker && !editingWorker && (
                    <button
                      type="button"
                      onClick={() => {
                        setWorkerNameInput(workerName);
                        setWorkerUpiInput(workerUpi);
                        setEditingWorker(true);
                      }}
                      aria-label="Edit worker name and UPI"
                      className="rounded-full p-0.5 text-bp-slate hover:text-bp-navy"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  )}
                </div>
                {editingWorker ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onUpdateWorker?.(
                        job.id,
                        workerNameInput.trim() || profile.worker_name,
                        workerUpiInput.trim() || profile.worker_upi
                      );
                      setEditingWorker(false);
                    }}
                    className="mt-1 space-y-1"
                  >
                    <input
                      type="text"
                      value={workerNameInput}
                      onChange={(e) => setWorkerNameInput(e.target.value)}
                      placeholder="Worker Name"
                      className="w-full rounded-lg border border-bp-border bg-white px-2 py-1 text-[11px] font-semibold text-bp-navy focus:border-bp-emerald focus:outline-none"
                    />
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={workerUpiInput}
                        onChange={(e) => setWorkerUpiInput(e.target.value)}
                        placeholder="worker@upi"
                        className="min-w-0 flex-1 rounded-lg border border-bp-border bg-white px-2 py-1 font-mono text-[11px] text-bp-navy focus:border-bp-emerald focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-full bg-bp-emerald px-2 py-1 text-[10px] font-semibold text-white"
                      >
                        Save
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-0.5">
                    <p className="truncate font-bold text-bp-navy">{workerName}</p>
                    <p className="truncate font-mono text-[10px] text-bp-slate">{workerUpi}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Core Scope & Initial Terms */}
            <motion.div
              key={`${job.id}-agreement-core`}
              variants={RECEIPT_LIST_VARIANTS}
              initial="hidden"
              animate="visible"
              className="divide-y divide-bp-border/60 rounded-xl border border-bp-border/80 bg-white px-3 text-sm"
            >
              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center justify-between gap-2 py-2.5">
                <div className="flex items-center gap-2.5">
                  <TradeIcon className="h-4 w-4 shrink-0 text-bp-navy/80" />
                  <span className="text-xs font-medium text-bp-slate">Job Scope</span>
                </div>
                <span className="font-bold text-bp-navy">{job.job_type}</span>
              </motion.div>

              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center justify-between gap-2 py-2.5">
                <div className="flex items-center gap-2.5">
                  <IndianRupee className="h-4 w-4 shrink-0 text-bp-navy/80" />
                  <span className="text-xs font-medium text-bp-slate">Agreed Base Price</span>
                </div>
                <span className="font-bold tabular-nums text-bp-navy">
                  ₹{baseAgreedTotal.toLocaleString('en-IN')}
                </span>
              </motion.div>

              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center justify-between gap-2 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Wallet className="h-4 w-4 shrink-0 text-bp-navy/80" />
                  <span className="text-xs font-medium text-bp-slate">Initial Advance Paid</span>
                </div>
                <span className="font-bold tabular-nums text-bp-emerald">
                  ₹{initialAdvance.toLocaleString('en-IN')}
                </span>
              </motion.div>

              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center justify-between gap-2 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Package className="h-4 w-4 shrink-0 text-bp-navy/80" />
                  <span className="text-xs font-medium text-bp-slate">Materials</span>
                </div>
                <span className="text-xs font-bold text-bp-navy">
                  {formatMaterialLabel(job.material_payer)}
                </span>
              </motion.div>

              <motion.div variants={RECEIPT_ROW_VARIANTS} className="flex items-center justify-between gap-2 py-2.5">
                <div className="flex items-center gap-2.5">
                  <Calendar className="h-4 w-4 shrink-0 text-bp-navy/80" />
                  <span className="text-xs font-medium text-bp-slate">Target Completion</span>
                </div>
                <span className="text-xs font-bold text-bp-navy">
                  {job.deadline_date ?? 'As agreed'}
                </span>
              </motion.div>
            </motion.div>

            {/* Optional Estimated Materials (Collapsed/hidden when empty unless toggled) */}
            {materials.length > 0 ? (
              <div className="rounded-xl border border-bp-border bg-bp-cream/55 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-bp-navy">
                    Estimated Materials ({materials.length})
                  </span>
                  {onAddMaterial && (
                    <button
                      type="button"
                      onClick={() => setShowMaterialComposer((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-bp-emerald shadow-sm"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add Material</span>
                    </button>
                  )}
                </div>
                <ul className="mt-1.5 space-y-1">
                  {materials.map((mat, idx) => (
                    <li key={`${mat.name}-${idx}`} className="flex items-center justify-between gap-2">
                      <span className="text-bp-navy">
                        • {mat.name}
                        {mat.qty ? ` (${mat.qty})` : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold tabular-nums text-bp-navy">
                          ₹{mat.cost_inr.toLocaleString('en-IN')}
                        </span>
                        {onRemoveMaterial && (
                          <button
                            type="button"
                            onClick={() => onRemoveMaterial(job.id, idx)}
                            aria-label={`Remove ${mat.name}`}
                            className="text-bp-slate hover:text-red-500"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {showMaterialComposer && renderMaterialAdder()}
              </div>
            ) : (
              onAddMaterial && (
                <div>
                  {!showMaterialComposer ? (
                    <button
                      type="button"
                      onClick={() => setShowMaterialComposer(true)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-bp-border px-3 py-1 text-[11px] font-semibold text-bp-slate hover:border-bp-emerald hover:text-bp-navy"
                    >
                      <Plus className="h-3 w-3 text-bp-emerald" />
                      <span>+ Add Material (Optional Voice / Manual)</span>
                    </button>
                  ) : (
                    renderMaterialAdder()
                  )}
                </div>
              )
            )}

            {/* Standard Terms & Conditions Card */}
            <div className="rounded-xl border border-bp-border/90 bg-[#F8FAFC] p-3 text-xs">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-bp-navy">
                <FileText className="h-3.5 w-3.5 text-bp-emerald" />
                <span>Standard Terms &amp; Conditions</span>
              </p>
              <ol className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-bp-slate">
                <li>
                  <strong className="text-bp-navy">1. Scope:</strong> Base rate covers agreed scope ({job.job_type}) only.
                </li>
                <li>
                  <strong className="text-bp-navy">2. Extra Work:</strong> Extra work / addendums will be billed separately with prior verbal or WhatsApp notice.
                </li>
                <li>
                  <strong className="text-bp-navy">3. Advances:</strong> Mid-job advances / kharchi deduct directly from the final balance.
                </li>
                <li>
                  <strong className="text-bp-navy">4. Payment:</strong> Remaining balance is due upon completion via Cash or UPI.
                </li>
              </ol>
            </div>
          </div>
        )}

        {/* =================== 2. FINAL BILL TAB =================== */}
        {activeTab === 'final_bill' && (
          <div className="px-4 pb-3 pt-2">
            {/* Section 1: Base Contract Work */}
            <motion.div
              key={`${job.id}-final-bill`}
              variants={RECEIPT_LIST_VARIANTS}
              initial="hidden"
              animate="visible"
              className="space-y-2.5 text-xs"
            >
              <motion.div
                variants={RECEIPT_ROW_VARIANTS}
                className="rounded-xl border border-bp-border/80 bg-white p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <TradeIcon className="h-4 w-4 shrink-0 text-bp-navy" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-bp-slate">
                        Base Contract Work
                      </p>
                      <p className="truncate text-sm font-bold text-bp-navy">
                        {job.job_type}
                        {job.customer_name && (
                          <span className="ml-1.5 text-xs font-medium text-bp-slate">
                            • {job.customer_name}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-bp-navy">
                    ₹{baseAgreedTotal.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between border-t border-bp-border/50 pt-1.5 text-[11px] text-bp-slate">
                  <span>Materials: {formatMaterialLabel(job.material_payer)}</span>
                  <span>Due: {job.deadline_date ?? 'As agreed'}</span>
                </div>
              </motion.div>

              {/* Section 2: Materials Breakdown (Optional — shown if materials exist, or quick + button) */}
              {materials.length > 0 ? (
                <div className="rounded-xl border border-bp-border/80 bg-bp-cream/55 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-bp-navy">
                      Materials Breakdown (
                      {job.material_payer === 'worker_reimbursed'
                        ? `Billed Extra +₹${materialsTotal.toLocaleString('en-IN')}`
                        : `₹${materialsTotal.toLocaleString('en-IN')} — ${formatMaterialLabel(job.material_payer)}`}
                      )
                    </p>
                    {onAddMaterial && (
                      <button
                        type="button"
                        onClick={() => setShowMaterialComposer((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-bp-emerald shadow-sm"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Add Material</span>
                      </button>
                    )}
                  </div>
                  <ul className="mt-1.5 space-y-1 text-bp-slate">
                    {materials.map((mat, idx) => (
                      <li key={`${mat.name}-${idx}`} className="flex items-center justify-between gap-2">
                        <span className="text-bp-navy">
                          • {mat.name}
                          {mat.qty ? ` (${mat.qty})` : ''}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold tabular-nums text-bp-navy">
                            {job.material_payer === 'worker_reimbursed' ? '+' : ''}₹
                            {mat.cost_inr.toLocaleString('en-IN')}
                          </span>
                          {onRemoveMaterial && (
                            <button
                              type="button"
                              onClick={() => onRemoveMaterial(job.id, idx)}
                              aria-label={`Remove ${mat.name}`}
                              className="text-bp-slate hover:text-red-500"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                  {showMaterialComposer && renderMaterialAdder()}
                </div>
              ) : (
                onAddMaterial && (
                  <div className="flex flex-col">
                    {!showMaterialComposer ? (
                      <button
                        type="button"
                        onClick={() => setShowMaterialComposer(true)}
                        className="self-start inline-flex items-center gap-1 rounded-full border border-bp-border bg-bp-cream/60 px-2.5 py-1 text-[11px] font-semibold text-bp-slate hover:border-bp-emerald hover:text-bp-navy"
                      >
                        <Plus className="h-3 w-3 text-bp-emerald" />
                        <span>+ Add Material</span>
                      </button>
                    ) : (
                      renderMaterialAdder()
                    )}
                  </div>
                )
              )}

              {/* Section 3: Extra Work & Addendums + Explicit Non-Confusing Action Buttons */}
              <div className="rounded-xl border border-bp-amberSoft/80 bg-bp-amberBg/45 p-3">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-bp-amberText">
                    Extra Work &amp; Addendums ({job.addendums.length})
                  </p>
                  {job.addendums.length > 0 && (
                    <span className="font-bold tabular-nums text-bp-amberText">
                      +₹
                      {job.addendums
                        .reduce((s, a) => s + a.amount_inr, 0)
                        .toLocaleString('en-IN')}
                    </span>
                  )}
                </div>

                {job.addendums.length > 0 ? (
                  <ul className="mt-1.5 space-y-1.5 text-bp-navy">
                    {job.addendums.map((item, idx) => (
                      <li
                        key={`${item.timestamp}-${idx}`}
                        className="flex items-start justify-between gap-2 border-t border-bp-amberSoft/40 pt-1"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold">+ {item.description}</p>
                          <p className="text-[10px] text-bp-slate">
                            {formatTime(item.timestamp)}
                          </p>
                        </div>
                        <span className="shrink-0 font-bold tabular-nums text-bp-amberText">
                          +₹{item.amount_inr.toLocaleString('en-IN')}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px] text-bp-slate">
                    No mid-job extras yet. Extra items increase your total bill.
                  </p>
                )}

                {/* Distinct Extra Work vs Kharchi Action Buttons */}
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => openUpdateComposer('extra')}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-bp-amberSoft bg-white px-2.5 py-2 text-[11px] font-bold text-bp-amberText shadow-sm transition-colors hover:bg-bp-amberBg/60"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Add Extra Work (Voice/Type)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openUpdateComposer('kharchi')}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-bp-emerald/40 bg-white px-2.5 py-2 text-[11px] font-bold text-bp-mintText shadow-sm transition-colors hover:bg-bp-mint/60"
                  >
                    <Wallet className="h-3.5 w-3.5 shrink-0 text-bp-emerald" />
                    <span className="truncate">Log Kharchi / Advance</span>
                  </button>
                </div>
              </div>

              {/* Section 4: Payments Received (Advances / Kharchi) */}
              <div className="rounded-xl border border-bp-border/80 bg-bp-mint/35 p-3">
                <div className="flex items-center justify-between">
                  <p className="font-bold text-bp-mintText">
                    Payments Received (Advances / Kharchi)
                  </p>
                  <span className="font-bold tabular-nums text-bp-emerald">
                    -₹{job.advance_paid_inr.toLocaleString('en-IN')}
                  </span>
                </div>
                {advancesLog.length > 0 ? (
                  <ul className="mt-1.5 space-y-1 text-bp-navy">
                    {advancesLog.map((adv, idx) => (
                      <li
                        key={`${adv.timestamp}-${idx}`}
                        className="flex items-center justify-between gap-2 border-t border-bp-emerald/15 pt-1"
                      >
                        <span className="truncate">
                          • {adv.note}{' '}
                          <span className="text-[10px] text-bp-slate">
                            ({formatTime(adv.timestamp)})
                          </span>
                        </span>
                        <span className="shrink-0 font-semibold tabular-nums text-bp-emerald">
                          -₹{adv.amount_inr.toLocaleString('en-IN')}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px] text-bp-slate">
                    No advances or kharchi logged yet.
                  </p>
                )}

                <div className="mt-2 flex items-center justify-between border-t border-bp-emerald/20 pt-1.5 text-[11px] font-semibold text-bp-navy">
                  <span>
                    Grand Total:{' '}
                    <span className="tabular-nums">
                      ₹{job.total_amount_inr.toLocaleString('en-IN')}
                    </span>
                  </span>
                  {onMarkSettled && !isSettled && (
                    <button
                      type="button"
                      onClick={() => onMarkSettled(job.id)}
                      className="inline-flex items-center gap-1 rounded-full bg-bp-emerald px-2.5 py-0.5 text-[10px] font-bold text-white shadow-sm"
                    >
                      <Check className="h-3 w-3" />
                      <span>Mark Settled</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Amber Warnings Banner if Advance > Total or Date Warning */}
              {(job.warnings?.length ?? 0) > 0 && (
                <div className="rounded-xl border border-amber-300 bg-bp-amberBg px-3 py-2 text-[11px] font-medium text-bp-amberText">
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <div className="space-y-0.5">
                      {job.warnings.map((w, idx) => (
                        <p key={idx}>{w}</p>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </motion.div>

            {/* Ticket Side Cutouts + Dashed Divider */}
            <div className="relative -mx-4 my-3 flex items-center">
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

            {/* Section 5: Net Balance Due + Audio Summary + Scannable UPI QR */}
            <motion.div
              animate={
                flashAmounts
                  ? { backgroundColor: ['#FEF3C7', '#A7F3D0', '#F8FAFC'] }
                  : { backgroundColor: '#F8FAFC' }
              }
              transition={{ duration: 0.9, ease: 'easeOut' }}
              className="mb-3 flex items-center justify-between rounded-2xl border border-bp-emerald/30 px-3.5 py-2.5"
            >
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-bp-slate">
                  Net Balance Due
                </p>
                {isSettled ? (
                  <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-bp-mint px-2.5 py-0.5 text-xs font-bold text-bp-mintText">
                    <CheckCircle2 className="h-3.5 w-3.5 text-bp-emerald" />
                    <span>Paid in Full ✓</span>
                  </span>
                ) : (
                  <p className="text-2xl font-extrabold tabular-nums tracking-tight text-bp-emerald">
                    ₹{due.toLocaleString('en-IN')}
                  </p>
                )}
              </div>
              <div className="text-right">
                <p className="text-[10px] font-semibold text-bp-slate">Payee UPI</p>
                <p className="font-mono text-[11px] font-bold text-bp-navy">
                  {effectiveQrUpi}
                </p>
              </div>
            </motion.div>

            <div className="flex items-center justify-between gap-3 pb-1">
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
                {isSettled && !showDemoQrWhenPaid ? (
                  <div className="flex flex-col items-center rounded-xl border border-bp-emerald/40 bg-bp-mint/60 px-2.5 py-2 text-center">
                    <CheckCircle2 className="h-7 w-7 text-bp-emerald" />
                    <span className="mt-1 text-[11px] font-bold text-bp-mintText">
                      Paid in Full ✓
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowDemoQrWhenPaid(true)}
                      className="mt-1 inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-bp-navy underline"
                    >
                      <QrCode className="h-2.5 w-2.5" />
                      <span>Show Merchant QR</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="mb-1 text-[10px] font-bold uppercase tracking-wide text-bp-slate">
                      {isSettled ? 'Merchant UPI QR' : 'Scan UPI QR'}
                    </span>
                    <div className="rounded-lg border border-bp-border bg-white p-1">
                      <QRCodeSVG
                        value={upiUri}
                        size={74}
                        level="M"
                        bgColor="#FFFFFF"
                        fgColor="#0D1B2A"
                      />
                    </div>
                    <span className="mt-1 text-[10px] font-bold text-bp-navy">
                      {due > 0
                        ? `Pay ₹${due.toLocaleString('en-IN')}`
                        : effectiveQrUpi}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* =================== 3. PROOF TAB (PROOF OF WORK + AUDIT VAULT) =================== */}
        {activeTab === 'proof' && (
          <div className="space-y-3 px-4 pb-4 pt-2 text-xs">
            {/* Hidden Image File / Camera Input */}
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handlePhotoFileUpload(e)}
              className="hidden"
            />

            {/* Work Completion Photos Section */}
            <div className="rounded-xl border border-bp-border bg-bp-cream/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold text-bp-navy">Work Completion Photos</p>
                  <p className="text-[10.5px] text-bp-slate">
                    Up to 4 offline-compressed site proofs ({photos.length}/4)
                  </p>
                </div>
                {photos.length > 0 && (
                  <span className="rounded-full bg-bp-mint px-2 py-0.5 text-[10px] font-bold text-bp-mintText">
                    {photos.length} Attached
                  </span>
                )}
              </div>

              {photos.length < 4 && (
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isProcessingPhoto}
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-bp-navy px-2.5 py-2 text-[11px] font-semibold text-white shadow-sm hover:bg-bp-navy/90 disabled:opacity-60"
                  >
                    <Camera className="h-3.5 w-3.5 text-bp-emerald" />
                    <span>{isProcessingPhoto ? 'Compressing...' : 'Upload / Capture'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLoadSamplePhoto}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-bp-emerald/40 bg-white px-2.5 py-2 text-[11px] font-semibold text-bp-navy shadow-sm hover:bg-bp-mint/40"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-bp-emerald" />
                    <span>Load Sample Photo</span>
                  </button>
                </div>
              )}

              {photos.length === 0 ? (
                <div className="mt-2.5 flex flex-col items-center rounded-xl border border-dashed border-bp-border bg-white/80 px-3 py-4 text-center">
                  <ImagePlus className="h-6 w-6 text-bp-slate/70" />
                  <p className="mt-1.5 text-[11px] font-medium text-bp-slate">
                    Add Before, In Progress, or Completed photos for customer proof &amp; PDF reports.
                  </p>
                </div>
              ) : (
                <div className="mt-2.5 space-y-2.5">
                  {photos.map((photo) => (
                    <div
                      key={photo.id}
                      className="rounded-xl border border-bp-border bg-white p-2 shadow-sm"
                    >
                      <div className="flex gap-2.5">
                        <img
                          src={photo.dataUrl}
                          alt={photo.caption || 'Work site proof'}
                          className="h-16 w-20 shrink-0 rounded-lg border border-bp-border object-cover"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex flex-wrap gap-1">
                              {(
                                [
                                  { val: 'before', label: 'Before' },
                                  { val: 'during', label: 'In Progress' },
                                  { val: 'completed', label: 'Completed' },
                                ] as const
                              ).map((t) => (
                                <button
                                  key={t.val}
                                  type="button"
                                  onClick={() =>
                                    onUpdateProofPhoto?.(job.id, photo.id, { tag: t.val })
                                  }
                                  className={`rounded-full px-2 py-0.5 text-[9.5px] font-bold transition-colors ${
                                    photo.tag === t.val
                                      ? t.val === 'completed'
                                        ? 'bg-bp-emerald text-white'
                                        : t.val === 'during'
                                          ? 'bg-amber-500 text-white'
                                          : 'bg-bp-navy text-white'
                                      : 'bg-bp-cream text-bp-slate hover:text-bp-navy'
                                  }`}
                                >
                                  {t.label}
                                </button>
                              ))}
                            </div>
                            {onRemoveProofPhoto && (
                              <button
                                type="button"
                                onClick={() => onRemoveProofPhoto(job.id, photo.id)}
                                aria-label="Delete photo"
                                className="rounded-full p-1 text-bp-slate hover:bg-red-50 hover:text-red-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Voice or Text Caption Input */}
                          <div className="mt-1.5 flex items-center gap-1">
                            <input
                              type="text"
                              value={photo.caption}
                              onChange={(e) =>
                                onUpdateProofPhoto?.(job.id, photo.id, {
                                  caption: e.target.value,
                                })
                              }
                              placeholder="Add caption..."
                              className="min-w-0 flex-1 rounded-lg border border-bp-border bg-bp-cream/50 px-2 py-1 text-[11px] text-bp-navy focus:border-bp-emerald focus:outline-none"
                            />
                            {(isSpeechRecognitionSupported() || allowCloudAudio) && (
                              <button
                                type="button"
                                onClick={() => handlePhotoCaptionMic(photo.id)}
                                aria-label="Speak photo caption"
                                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${
                                  listeningPhotoId === photo.id
                                    ? 'bg-red-500 text-white animate-pulse'
                                    : 'bg-bp-mint text-bp-emerald'
                                }`}
                              >
                                <Mic className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          <p className="mt-1 text-[9.5px] text-bp-slate">
                            {formatTime(photo.timestamp)}
                          </p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* SHA-256 Digest Card */}
            <div className="rounded-xl border border-bp-border bg-bp-cream/70 p-3">
              <div className="flex items-center justify-between">
                <span className="font-bold uppercase tracking-wider text-bp-slate">
                  SHA-256 Tamper-Evident Digest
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
              <p className="mt-1.5 break-all font-mono text-[10.5px] leading-relaxed text-bp-navy">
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

            {/* Full Itemized Timeline Log */}
            <div className="rounded-xl border border-bp-border/80 bg-white p-3">
              <p className="font-bold text-bp-navy">Full Itemized Timeline Log</p>
              <ul className="mt-2 space-y-1.5 text-bp-slate">
                <li className="flex items-center justify-between">
                  <span>• Agreement Locked (₹{baseAgreedTotal.toLocaleString('en-IN')})</span>
                  <span>{formatTime(job.created_at)}</span>
                </li>
                {job.addendums.map((add, i) => (
                  <li
                    key={`${add.timestamp}-${i}`}
                    className="flex items-center justify-between text-bp-amberText"
                  >
                    <span>
                      • Extra Work: {add.description} (+₹{add.amount_inr.toLocaleString('en-IN')})
                    </span>
                    <span>{formatTime(add.timestamp)}</span>
                  </li>
                ))}
                {advancesLog.map((adv, i) => (
                  <li
                    key={`${adv.timestamp}-${i}`}
                    className="flex items-center justify-between text-bp-emerald"
                  >
                    <span>
                      • {adv.note}: ₹{adv.amount_inr.toLocaleString('en-IN')}
                    </span>
                    <span>{formatTime(adv.timestamp)}</span>
                  </li>
                ))}
                {photos.map((photo, i) => (
                  <li
                    key={`${photo.id}-${i}`}
                    className="flex items-center justify-between text-bp-navy"
                  >
                    <span className="truncate pr-2">
                      • Photo ({photo.tag}): {photo.caption || 'Attached'}
                    </span>
                    <span className="shrink-0">{formatTime(photo.timestamp)}</span>
                  </li>
                ))}
                {isConfirmed && (
                  <li className="flex items-center justify-between font-semibold text-bp-emerald">
                    <span>
                      • {job.status === 'settled' ? 'Settled & Client 👍 Confirmed' : 'Client 👍 Confirmed'}
                    </span>
                    <span>{formatTime(job.updated_at)}</span>
                  </li>
                )}
              </ul>
              <p className="mt-2 border-t border-bp-border/60 pt-2 text-[11px] text-bp-slate">
                Worker: <strong className="text-bp-navy">{workerName}</strong> • UPI:{' '}
                <strong className="font-mono text-bp-navy">{workerUpi}</strong>
              </p>
            </div>
          </div>
        )}

        {/* Bottom perforated edge dots */}
        <div
          aria-hidden="true"
          className="h-2 w-full bg-[radial-gradient(circle_at_8px_8px,#F7F6F2_4px,transparent_4.5px)] bg-[length:16px_8px]"
        />
      </div>

      {/* Monospace SHA-256 Line */}
      <p className="mt-2 text-center font-mono text-[11px] font-medium tracking-wide text-bp-slate">
        SHA-256: {shortHash}
      </p>

      {/* Focused Inline Voice / Type Composer for "+ Add Extra Work" or "+ Log Kharchi" */}
      {composerMode !== null && (
        <form
          onSubmit={handleMidJobSubmit}
          className={`mt-2.5 rounded-2xl border bg-white p-3 shadow-sm ${
            composerMode === 'extra'
              ? 'border-bp-amberSoft'
              : 'border-bp-emerald/45'
          }`}
        >
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span
              className={`font-bold ${
                composerMode === 'extra' ? 'text-bp-amberText' : 'text-bp-mintText'
              }`}
            >
              {composerMode === 'extra'
                ? 'Add Extra Work (Increases Total Bill)'
                : 'Log Kharchi / Advance (Deducts from Balance)'}
            </span>
            <button
              type="button"
              onClick={() => {
                speechCtrlRef.current?.stop();
                setIsListeningUpdate(false);
                setComposerMode(null);
              }}
              className="text-[11px] font-semibold text-bp-slate hover:text-bp-navy"
            >
              Cancel
            </button>
          </div>

          {isListeningUpdate && (
            <div className="mb-2 flex items-center gap-2 rounded-xl bg-bp-mint/70 px-2.5 py-1.5 text-[11px] font-medium text-bp-mintText">
              <span className="h-2 w-2 animate-ping rounded-full bg-red-500" />
              <span>
                {midJobInput
                  ? `Heard: “${midJobInput}”`
                  : composerMode === 'extra'
                    ? 'Speak e.g. “Outside gate paint 1500”...'
                    : 'Speak e.g. “2000 kharchi mila”...'}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleMidJobMic(composerMode)}
              aria-label="Speak update"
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
              placeholder={
                composerMode === 'extra'
                  ? 'e.g. Door painting 1500 extra'
                  : 'e.g. 2000 kharchi mila'
              }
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
        </form>
      )}

      {voiceError && (
        <div
          role="alert"
          className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-300 bg-bp-amberBg px-3 py-2 text-[11px] font-medium text-bp-amberText"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{voiceError}</span>
        </div>
      )}

      {shareNotice && (
        <div className="mt-2.5 rounded-xl border border-bp-emerald/30 bg-bp-mint/70 px-3 py-2 text-[11px] font-medium text-bp-mintText">
          {shareNotice}
        </div>
      )}

      {/* Primary Action Bar (Tab-aware Dedicated Download PDF + Send on WhatsApp) */}
      <div className="mt-3 flex flex-col gap-2">
        <button
          type="button"
          disabled={busyPdfAction !== null}
          onClick={() => {
            if (activeTab === 'agreement') void handleAgreementPdf(false);
            else if (activeTab === 'proof') void handleProofPdf(false);
            else void handleFinalBillPdf(false);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-full border border-bp-emerald bg-white px-4 py-3 text-[13px] font-bold text-bp-emerald shadow-sm transition-colors hover:bg-bp-mint/40 disabled:opacity-60"
        >
          <Download className="h-4 w-4 shrink-0" />
          <span>
            {busyPdfAction
              ? 'Preparing PDF...'
              : activeTab === 'agreement'
                ? 'Download Agreement PDF'
                : activeTab === 'proof'
                  ? 'Download Proof of Work PDF'
                  : 'Download Final Bill PDF'}
          </span>
        </button>

        <button
          type="button"
          disabled={busyPdfAction !== null}
          onClick={() => {
            if (activeTab === 'agreement') void handleAgreementPdf(true);
            else if (activeTab === 'proof') void handleProofPdf(true);
            else void handleFinalBillPdf(true);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-full bg-bp-emerald px-4 py-3.5 text-[14px] font-bold text-white shadow-card transition-colors hover:bg-bp-emerald/95 disabled:opacity-60"
        >
          <MessageCircle className="h-4 w-4 shrink-0" />
          <span>Send PDF &amp; Message on WhatsApp</span>
        </button>
      </div>
    </div>
  );
}

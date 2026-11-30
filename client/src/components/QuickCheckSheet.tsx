import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle,
  AudioLines,
  Building2,
  Calendar,
  Check,
  HardHat,
  Lock,
  MessageCircle,
  PackagePlus,
  Pencil,
  Plus,
  Receipt,
  User,
  Volume2,
  X,
} from 'lucide-react';
import {
  computeJobTotals,
  getBaseTotalInr,
  sumMaterials,
  type AppLanguage,
  type EngineMode,
  type JobRecord,
  type MaterialItem,
} from '../types/job';
import { parseFollowUpAnswer, type FollowUpField } from '../engine/localParser';
import {
  formatSpeechErrorMessage,
  playConfirmChime,
  speakText,
  startSpeechRecognition,
  stopSpeaking,
  type SpeechController,
} from '../engine/speech';
import { MicOrb } from './MicOrb';

interface QuickCheckSheetProps {
  deal: JobRecord;
  language: AppLanguage;
  engineMode?: EngineMode | null;
  onUpdateDeal: (updated: JobRecord) => void;
  onLockAndSend: (finalDeal: JobRecord) => void;
  onClose: () => void;
}

interface FollowUpPrompt {
  field: FollowUpField | null;
  spoken: string;
  hint: string;
}

function getActiveFollowUp(
  deal: JobRecord,
  language: AppLanguage,
  forcedField: FollowUpField | null
): FollowUpPrompt {
  const hasInvalidDateWarning = deal.warnings.some((w) => /invalid date|calendar/i.test(w));
  const targetField: FollowUpField | null =
    forcedField ??
    (hasInvalidDateWarning
      ? 'deadline_date'
      : deal.warnings.length > 0 && deal.advance_paid_inr > deal.total_amount_inr
        ? 'total_amount_inr'
        : (deal.missing_fields[0] as FollowUpField | undefined) ?? null);

  if (!targetField) {
    return {
      field: null,
      spoken:
        language === 'mr-IN'
          ? 'सगळी माहिती पक्की आहे! लॉक करायचं का?'
          : language === 'en-IN'
            ? 'All deal details verified!'
            : 'Sab details pakki hain! Lock karein?',
      hint: '(Ready to lock SHA-256 receipt & send on WhatsApp)',
    };
  }

  if (targetField === 'customer_name') {
    return {
      field: 'customer_name',
      spoken:
        language === 'mr-IN'
          ? 'ग्राहकाचे नाव काय आहे?'
          : language === 'en-IN'
            ? 'What is the customer name?'
            : 'Customer ka naam kya hai?',
      hint: '(e.g. Sharma ji, Mrs. Deshmukh)',
    };
  }

  if (targetField === 'material_payer') {
    const isPainting = /paint/i.test(deal.job_type);
    const spoken =
      language === 'mr-IN'
        ? isPainting
          ? 'पेंटचा खर्च कोण देणार?'
          : 'सामानाचा खर्च कोण देणार?'
        : language === 'en-IN'
          ? isPainting
            ? 'Who pays for the paint?'
            : 'Who pays for materials?'
          : isPainting
            ? 'Paint ka kharcha kaun dega?'
            : 'Saman ka kharcha kaun dega?';
    return {
      field: 'material_payer',
      spoken,
      hint: isPainting ? '(Who pays for paint?)' : '(Who pays for materials?)',
    };
  }

  if (targetField === 'total_amount_inr') {
    const isOverflowWarning =
      deal.advance_paid_inr > deal.total_amount_inr && deal.total_amount_inr > 0;
    return {
      field: 'total_amount_inr',
      spoken: isOverflowWarning
        ? language === 'mr-IN'
          ? 'अॅडव्हान्स एकूण रकमेपेक्षा जास्त आहे — योग्य रक्कम सांगा?'
          : language === 'en-IN'
            ? 'Advance is higher than the total. What is the correct total?'
            : 'Advance total se zyada hai — sahi total batayein?'
        : language === 'mr-IN'
          ? 'एकूण किती रुपये ठरले?'
          : language === 'en-IN'
            ? 'What is the total deal amount?'
            : 'Total kitna rupaya tay hua?',
      hint: isOverflowWarning
        ? '(Advance exceeds total — speak or edit total amount)'
        : '(What is the total deal amount?)',
    };
  }

  if (targetField === 'advance_paid_inr') {
    return {
      field: 'advance_paid_inr',
      spoken:
        language === 'mr-IN'
          ? 'अॅडव्हान्स किती मिळाला?'
          : language === 'en-IN'
            ? 'How much advance did you receive?'
            : 'Advance kitna mila?',
      hint: '(How much advance was paid?)',
    };
  }

  return {
    field: 'deadline_date',
    spoken:
      language === 'mr-IN'
        ? 'काम कधीपर्यंत पूर्ण होईल?'
        : language === 'en-IN'
          ? 'When is the job due?'
          : 'Kaam kab tak khatam hoga?',
    hint: hasInvalidDateWarning
      ? '(Please pick or speak a valid calendar date)'
      : '(When should the job be finished?)',
  };
}

export function QuickCheckSheet({
  deal,
  language,
  engineMode = null,
  onUpdateDeal,
  onLockAndSend,
  onClose,
}: QuickCheckSheetProps) {
  const [forcedField, setForcedField] = useState<FollowUpField | null>(null);
  const [showNumberEditor, setShowNumberEditor] = useState(false);
  const [showCustomerEditor, setShowCustomerEditor] = useState(false);
  const [showMaterialEditor, setShowMaterialEditor] = useState(false);

  const [customerDraft, setCustomerDraft] = useState(deal.customer_name || '');
  const [totalDraft, setTotalDraft] = useState(String(deal.total_amount_inr || ''));
  const [advanceDraft, setAdvanceDraft] = useState(String(deal.advance_paid_inr || ''));
  const [matNameDraft, setMatNameDraft] = useState('');
  const [matCostDraft, setMatCostDraft] = useState('');

  const [isListening, setIsListening] = useState(false);
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [flashedFields, setFlashedFields] = useState<
    Partial<Record<FollowUpField, boolean>>
  >({});

  const controllerRef = useRef<SpeechController | null>(null);
  const lastSpokenRef = useRef<string>('');
  const targetFieldRef = useRef<FollowUpField>('material_payer');
  const flashTimerRef = useRef<number | null>(null);

  const prompt = getActiveFollowUp(deal, language, forcedField);
  targetFieldRef.current = prompt.field ?? 'material_payer';

  useEffect(() => {
    setCustomerDraft(deal.customer_name || '');
    setTotalDraft(String(deal.total_amount_inr || ''));
    setAdvanceDraft(String(deal.advance_paid_inr || ''));
  }, [deal.customer_name, deal.total_amount_inr, deal.advance_paid_inr]);

  // Speak the active follow-up question aloud once when it changes
  useEffect(() => {
    if (prompt.spoken && prompt.spoken !== lastSpokenRef.current) {
      lastSpokenRef.current = prompt.spoken;
      speakText(prompt.spoken, language);
    }
  }, [prompt.spoken, language]);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      controllerRef.current?.abort();
      stopSpeaking();
    };
  }, []);

  const triggerFieldFlash = (fields: FollowUpField[]) => {
    if (fields.length === 0) return;
    const next: Partial<Record<FollowUpField, boolean>> = {};
    for (const f of fields) next[f] = true;
    setFlashedFields(next);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => {
      setFlashedFields({});
    }, 950);
  };

  const handleApplyFollowUp = (answerText: string, fieldOverride?: FollowUpField) => {
    const targetField = fieldOverride ?? prompt.field ?? 'material_payer';
    const updated = parseFollowUpAnswer(answerText, targetField, deal);
    playConfirmChime();
    triggerFieldFlash([targetField]);
    setForcedField(null);
    setVoiceFeedback(null);
    onUpdateDeal(updated);
  };

  const handleToggleMiniMic = () => {
    if (isListening) {
      controllerRef.current?.stop();
      setVoiceFeedback('Finishing transcript...');
      return;
    }

    stopSpeaking();
    setVoiceFeedback(null);
    const allowCloudAudio = engineMode === 'hybrid_ai';

    const ctrl = startSpeechRecognition({
      lang: language,
      continuous: true,
      silenceTimeoutMs: 2500,
      allowCloudAudioFallback: allowCloudAudio,
      onStart: () => {
        setIsListening(true);
        setVoiceFeedback('Listening... speak your answer');
      },
      onInterim: (text) => setVoiceFeedback(`Heard: “${text}”`),
      onFinal: (text) => {
        setIsListening(false);
        const target = targetFieldRef.current;
        const updated = parseFollowUpAnswer(text, target, deal);

        const resolved =
          (target === 'material_payer' && updated.material_payer !== null) ||
          (target === 'customer_name' && Boolean(updated.customer_name)) ||
          (target === 'total_amount_inr' &&
            updated.total_amount_inr !== deal.total_amount_inr &&
            updated.total_amount_inr > 0) ||
          (target === 'advance_paid_inr' &&
            updated.advance_paid_inr !== deal.advance_paid_inr) ||
          (target === 'deadline_date' &&
            updated.deadline_date !== null &&
            updated.warnings.length === 0);

        if (resolved) {
          playConfirmChime();
          triggerFieldFlash([target]);
          setForcedField(null);
          setVoiceFeedback(`Heard: “${text}” ✓`);
          onUpdateDeal(updated);
        } else {
          if (updated.warnings.length > deal.warnings.length) {
            onUpdateDeal(updated);
          }
          setVoiceFeedback(
            target === 'deadline_date' && updated.warnings.length > 0
              ? updated.warnings[0]
              : `Heard “${text}” — say “Sir denge” / “Main dunga” or tap a chip.`
          );
        }
      },
      onError: (err) => {
        setIsListening(false);
        setVoiceFeedback(formatSpeechErrorMessage(err, allowCloudAudio));
        if (err === 'unsupported' || err === 'not-allowed' || err === 'network') {
          if (prompt.field === 'total_amount_inr' || prompt.field === 'advance_paid_inr') {
            setShowNumberEditor(true);
          } else if (prompt.field === 'customer_name') {
            setShowCustomerEditor(true);
          }
        }
      },
      onEnd: () => setIsListening(false),
    });

    controllerRef.current = ctrl;
  };

  const handleSaveNumbers = () => {
    const parsedTotal = Math.max(0, Number(totalDraft.replace(/[^\d.]/g, '')) || 0);
    const parsedAdvance = Math.max(0, Number(advanceDraft.replace(/[^\d.]/g, '')) || 0);

    let updated = parseFollowUpAnswer(String(parsedTotal), 'total_amount_inr', deal);
    updated = parseFollowUpAnswer(String(parsedAdvance), 'advance_paid_inr', updated);

    const changed: FollowUpField[] = [];
    if (updated.total_amount_inr !== deal.total_amount_inr) {
      changed.push('total_amount_inr');
    }
    if (updated.advance_paid_inr !== deal.advance_paid_inr) {
      changed.push('advance_paid_inr');
    }

    playConfirmChime();
    triggerFieldFlash(changed.length > 0 ? changed : ['total_amount_inr', 'advance_paid_inr']);
    setShowNumberEditor(false);
    setForcedField(null);
    onUpdateDeal(updated);
  };

  const handleSaveCustomerName = () => {
    const trimmed = customerDraft.trim();
    playConfirmChime();
    triggerFieldFlash(['customer_name']);
    setShowCustomerEditor(false);
    setForcedField(null);
    onUpdateDeal({
      ...deal,
      customer_name: trimmed,
      updated_at: new Date().toISOString(),
    });
  };

  const handleAddMaterialItem = () => {
    const name = matNameDraft.trim();
    const cost = Math.max(0, Math.round(Number(matCostDraft.replace(/[^\d.]/g, '')) || 0));
    if (!name || cost <= 0) return;

    const nextMaterials: MaterialItem[] = [...(deal.materials_list ?? []), { name, cost_inr: cost }];
    const baseTotal = getBaseTotalInr(deal);
    const financials = computeJobTotals({
      baseTotal,
      addendums: deal.addendums ?? [],
      materialsList: nextMaterials,
      materialPayer: deal.material_payer,
      advancePaid: deal.advance_paid_inr,
    });

    playConfirmChime();
    setMatNameDraft('');
    setMatCostDraft('');
    setShowMaterialEditor(false);
    onUpdateDeal({
      ...deal,
      base_total_inr: financials.base_total_inr,
      total_amount_inr: financials.total_amount_inr,
      balance_due_inr: financials.balance_due_inr,
      materials_list: nextMaterials,
      updated_at: new Date().toISOString(),
    });
  };

  const handleSetReimbursedMaterials = () => {
    const baseTotal = getBaseTotalInr(deal);
    const financials = computeJobTotals({
      baseTotal,
      addendums: deal.addendums ?? [],
      materialsList: deal.materials_list ?? [],
      materialPayer: 'worker_reimbursed',
      advancePaid: deal.advance_paid_inr,
    });
    playConfirmChime();
    triggerFieldFlash(['material_payer']);
    setForcedField(null);
    onUpdateDeal({
      ...deal,
      material_payer: 'worker_reimbursed',
      missing_fields: deal.missing_fields.filter((f) => f !== 'material_payer'),
      base_total_inr: financials.base_total_inr,
      total_amount_inr: financials.total_amount_inr,
      balance_due_inr: financials.balance_due_inr,
      updated_at: new Date().toISOString(),
    });
  };

  const isMissingTotal = deal.missing_fields.includes('total_amount_inr');
  const isMissingMaterial = deal.missing_fields.includes('material_payer');
  const isMissingDeadline = deal.missing_fields.includes('deadline_date');
  const hasAdvanceWarning = deal.advance_paid_inr > deal.total_amount_inr && deal.total_amount_inr > 0;
  const materialsTotal = sumMaterials(deal.materials_list);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-30 flex justify-center bg-bp-navy/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 60, opacity: 0 }}
        transition={{ type: 'spring', damping: 28, stiffness: 320 }}
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-[430px] flex-col justify-end"
      >
        {/* Floating Summary Card above the Quick Check sheet */}
        <div className="mx-4 mb-2.5 max-h-[44vh] overflow-y-auto rounded-2xl border border-bp-border bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-bp-border/80 px-4 py-2.5">
            <h2 className="text-[16px] font-bold tracking-tight text-bp-navy">
              {deal.job_type} —{' '}
              {deal.total_amount_inr > 0
                ? `₹${deal.total_amount_inr.toLocaleString('en-IN')}`
                : '₹?'}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close quick check"
              className="rounded-full p-1 text-bp-slate hover:bg-bp-cream hover:text-bp-navy"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="divide-y divide-bp-border/60 text-sm">
            {/* Customer Name Optional Chip Row */}
            <motion.button
              type="button"
              onClick={() => {
                setForcedField('customer_name');
                setShowCustomerEditor((v) => !v);
              }}
              animate={
                flashedFields.customer_name
                  ? { backgroundColor: ['#FEF3C7', '#A7F3D0', '#FFFFFF'] }
                  : { backgroundColor: '#FFFFFF' }
              }
              transition={{ duration: 0.9, ease: 'easeOut' }}
              className="flex w-full items-center justify-between px-4 py-2 text-left hover:bg-bp-cream/60"
            >
              <span className="inline-flex items-center gap-1.5 text-bp-slate">
                <User className="h-3.5 w-3.5" />
                <span>Customer:</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-bp-navy">
                {deal.customer_name ? (
                  deal.customer_name
                ) : (
                  <span className="rounded-full border border-dashed border-bp-border px-2 py-0.5 text-[11px] font-medium text-bp-slate">
                    + Add Customer
                  </span>
                )}
              </span>
            </motion.button>

            {/* Total Deal Row */}
            <motion.button
              type="button"
              onClick={() => {
                setForcedField('total_amount_inr');
                setShowNumberEditor(true);
              }}
              animate={
                flashedFields.total_amount_inr
                  ? { backgroundColor: ['#FEF3C7', '#A7F3D0', '#FFFFFF'] }
                  : { backgroundColor: isMissingTotal ? '#FEF3C7' : '#FFFFFF' }
              }
              transition={{ duration: 0.9, ease: 'easeOut' }}
              className={`flex w-full items-center justify-between px-4 py-2 text-left ${
                isMissingTotal ? 'font-semibold text-bp-amberText' : 'hover:bg-bp-cream/60'
              }`}
            >
              <span>Total Deal:</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-bp-navy">
                {flashedFields.total_amount_inr && (
                  <Check className="h-3.5 w-3.5 text-bp-emerald" />
                )}
                {deal.total_amount_inr > 0
                  ? `₹${deal.total_amount_inr.toLocaleString('en-IN')}`
                  : 'Speak total ₹'}
              </span>
            </motion.button>

            {/* Materials Row */}
            <motion.button
              type="button"
              onClick={() => setForcedField('material_payer')}
              animate={
                flashedFields.material_payer
                  ? { backgroundColor: ['#FEF3C7', '#A7F3D0', '#FFFFFF'] }
                  : { backgroundColor: isMissingMaterial ? '#FEF3C7' : '#FFFFFF' }
              }
              transition={{ duration: 0.9, ease: 'easeOut' }}
              className={`flex w-full items-center justify-between px-4 py-2 text-left ${
                isMissingMaterial
                  ? 'font-semibold text-bp-amberText'
                  : 'hover:bg-bp-cream/60'
              }`}
            >
              <span>
                Materials:{' '}
                {deal.material_payer === null ? 'Who pays?' : ''}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  isMissingMaterial ? 'text-bp-amberText' : 'text-bp-navy'
                }`}
              >
                {flashedFields.material_payer && (
                  <Check className="h-3.5 w-3.5 text-bp-emerald" />
                )}
                {deal.material_payer === 'client'
                  ? 'Client Pays'
                  : deal.material_payer === 'worker'
                    ? 'Worker (Included)'
                    : deal.material_payer === 'worker_reimbursed'
                      ? `Billed Extra (+₹${materialsTotal.toLocaleString('en-IN')})`
                      : 'Missing'}
              </span>
            </motion.button>

            {/* Optional Materials Line-Items Strip */}
            <div className="flex items-center justify-between bg-bp-cream/35 px-4 py-1.5 text-xs">
              <span className="text-bp-slate">
                {(deal.materials_list?.length ?? 0) > 0
                  ? `${deal.materials_list.length} items (₹${materialsTotal.toLocaleString('en-IN')})`
                  : 'Material items (optional)'}
              </span>
              <button
                type="button"
                onClick={() => setShowMaterialEditor((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-bp-navy shadow-sm hover:bg-bp-mint/50"
              >
                <PackagePlus className="h-3 w-3 text-bp-emerald" />
                <span>{showMaterialEditor ? 'Close' : '+ Material'}</span>
              </button>
            </div>

            {/* Advance Row */}
            <motion.button
              type="button"
              onClick={() => {
                setForcedField('advance_paid_inr');
                setShowNumberEditor(true);
              }}
              animate={
                flashedFields.advance_paid_inr
                  ? { backgroundColor: ['#FEF3C7', '#A7F3D0', '#FFFFFF'] }
                  : { backgroundColor: hasAdvanceWarning ? '#FEF3C7' : '#FFFFFF' }
              }
              transition={{ duration: 0.9, ease: 'easeOut' }}
              className={`flex w-full items-center justify-between px-4 py-2 text-left ${
                hasAdvanceWarning
                  ? 'font-semibold text-bp-amberText'
                  : 'hover:bg-bp-cream/60'
              }`}
            >
              <span>Advance:</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-bp-navy">
                {flashedFields.advance_paid_inr && (
                  <Check className="h-3.5 w-3.5 text-bp-emerald" />
                )}
                ₹{deal.advance_paid_inr.toLocaleString('en-IN')}
              </span>
            </motion.button>

            {/* Due Date Row */}
            <motion.button
              type="button"
              onClick={() => setForcedField('deadline_date')}
              animate={
                flashedFields.deadline_date
                  ? { backgroundColor: ['#FEF3C7', '#A7F3D0', '#FFFFFF'] }
                  : { backgroundColor: isMissingDeadline ? '#FEF3C7' : '#FFFFFF' }
              }
              transition={{ duration: 0.9, ease: 'easeOut' }}
              className={`flex w-full items-center justify-between px-4 py-2 text-left ${
                isMissingDeadline
                  ? 'font-semibold text-bp-amberText'
                  : 'hover:bg-bp-cream/60'
              }`}
            >
              <span>Due Date:</span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-bp-navy">
                {flashedFields.deadline_date && (
                  <Check className="h-3.5 w-3.5 text-bp-emerald" />
                )}
                {deal.deadline_date ?? 'When due?'}
              </span>
            </motion.button>
          </div>

          {deal.warnings.length > 0 && (
            <div className="flex items-start gap-2 border-t border-bp-amberSoft/60 bg-bp-amberBg px-4 py-2 text-xs font-medium text-bp-amberText">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{deal.warnings[0]}</span>
            </div>
          )}
        </div>

        {/* Bottom Quick Check Sheet */}
        <div className="rounded-t-[28px] bg-white px-5 pb-5 pt-3 shadow-2xl">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-bp-border" />

          <div className="flex items-center justify-center gap-2">
            <h3 className="text-[18px] font-bold text-bp-navy">Quick Check</h3>
            <button
              type="button"
              onClick={() => speakText(prompt.spoken, language)}
              aria-label="Replay question aloud"
              className="rounded-full p-1 text-bp-emerald hover:bg-bp-mint"
            >
              <Volume2 className="h-4 w-4" />
            </button>
          </div>

          {/* Inline Optional Editors */}
          <AnimatePresence>
            {showCustomerEditor && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-2.5 overflow-hidden rounded-2xl border border-bp-border bg-bp-cream/60 p-3"
              >
                <label className="block text-left text-[11px] font-semibold text-bp-slate">
                  Customer Name (Optional)
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="text"
                      value={customerDraft}
                      onChange={(e) => setCustomerDraft(e.target.value)}
                      placeholder="e.g. Sharma ji, Mrs. Deshmukh"
                      className="min-w-0 flex-1 rounded-xl border border-bp-border bg-white px-2.5 py-1.5 text-sm font-semibold text-bp-navy focus:border-bp-emerald focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSaveCustomerName}
                      className="inline-flex items-center gap-1 rounded-full bg-bp-navy px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Save</span>
                    </button>
                  </div>
                </label>
              </motion.div>
            )}

            {showMaterialEditor && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-2.5 overflow-hidden rounded-2xl border border-bp-border bg-bp-cream/60 p-3"
              >
                <p className="text-left text-[11px] font-semibold text-bp-slate">
                  Add Material Item (e.g. Asian Paints ₹3500)
                </p>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="text"
                    value={matNameDraft}
                    onChange={(e) => setMatNameDraft(e.target.value)}
                    placeholder="Item name"
                    className="min-w-0 flex-1 rounded-xl border border-bp-border bg-white px-2.5 py-1.5 text-xs font-semibold text-bp-navy focus:border-bp-emerald focus:outline-none"
                  />
                  <input
                    type="number"
                    inputMode="numeric"
                    value={matCostDraft}
                    onChange={(e) => setMatCostDraft(e.target.value)}
                    placeholder="₹ Cost"
                    className="w-24 rounded-xl border border-bp-border bg-white px-2.5 py-1.5 text-xs font-bold text-bp-navy focus:border-bp-emerald focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddMaterialItem}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bp-emerald text-white"
                    aria-label="Add material item"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Spoken Follow-Up Bubble */}
          <div className="mt-2.5 flex items-center gap-3 rounded-2xl bg-bp-mint px-4 py-2.5">
            <AudioLines className="h-6 w-6 shrink-0 text-bp-emerald" />
            <div className="min-w-0 flex-1 text-left">
              <p className="text-sm font-semibold leading-snug text-bp-navy">
                {prompt.spoken}
              </p>
              <p className="text-xs font-medium text-bp-mintText/80">
                {prompt.hint}
              </p>
            </div>
          </div>

          {/* Contextual Quick Tap Chips */}
          {prompt.field === 'material_payer' && (
            <div className="mt-3 space-y-2">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleApplyFollowUp('Client pays', 'material_payer')}
                  className={`flex items-center justify-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold transition-colors ${
                    deal.material_payer === 'client'
                      ? 'border-bp-emerald bg-bp-mint text-bp-mintText'
                      : 'border-bp-border bg-white text-bp-navy hover:bg-bp-cream'
                  }`}
                >
                  <Building2 className="h-4 w-4 text-bp-navy/80" />
                  <span>Client Pays</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyFollowUp('Worker pays', 'material_payer')}
                  className={`flex items-center justify-center gap-2 rounded-full border px-3 py-2 text-sm font-semibold transition-colors ${
                    deal.material_payer === 'worker'
                      ? 'border-bp-emerald bg-bp-mint text-bp-mintText'
                      : 'border-bp-border bg-white text-bp-navy hover:bg-bp-cream'
                  }`}
                >
                  <HardHat className="h-4 w-4 text-bp-navy/80" />
                  <span>Worker Pays</span>
                </button>
              </div>
              {(deal.materials_list?.length ?? 0) > 0 && (
                <button
                  type="button"
                  onClick={handleSetReimbursedMaterials}
                  className={`flex w-full items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                    deal.material_payer === 'worker_reimbursed'
                      ? 'border-bp-emerald bg-bp-mint text-bp-mintText'
                      : 'border-bp-border bg-bp-cream/50 text-bp-navy hover:bg-bp-cream'
                  }`}
                >
                  <Receipt className="h-3.5 w-3.5 text-bp-emerald" />
                  <span>Worker buys materials &amp; bills Client extra (+₹{materialsTotal.toLocaleString('en-IN')})</span>
                </button>
              )}
            </div>
          )}

          {prompt.field === 'deadline_date' && (
            <div className="mt-3 grid grid-cols-2 gap-2">
              {['Today', 'Tomorrow', 'Sunday', 'In 3 days'].map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleApplyFollowUp(day, 'deadline_date')}
                  className="flex items-center justify-center gap-1.5 rounded-full border border-bp-border bg-white px-3 py-2 text-xs font-semibold text-bp-navy hover:bg-bp-cream"
                >
                  <Calendar className="h-3.5 w-3.5 text-bp-emerald" />
                  <span>{day}</span>
                </button>
              ))}
            </div>
          )}

          {/* Inline Fix Number Single-Field Editor */}
          <AnimatePresence>
            {showNumberEditor && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mt-2.5 overflow-hidden rounded-2xl border border-bp-amberSoft bg-bp-amberBg/60 p-3"
              >
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-left text-[11px] font-semibold text-bp-amberText">
                    Total (₹)
                    <input
                      type="number"
                      inputMode="numeric"
                      value={totalDraft}
                      onChange={(e) => setTotalDraft(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-bp-border bg-white px-2.5 py-1.5 text-sm font-bold text-bp-navy focus:border-bp-emerald focus:outline-none"
                    />
                  </label>
                  <label className="block text-left text-[11px] font-semibold text-bp-amberText">
                    Advance (₹)
                    <input
                      type="number"
                      inputMode="numeric"
                      value={advanceDraft}
                      onChange={(e) => setAdvanceDraft(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-bp-border bg-white px-2.5 py-1.5 text-sm font-bold text-bp-navy focus:border-bp-emerald focus:outline-none"
                    />
                  </label>
                </div>
                <div className="mt-2.5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowNumberEditor(false)}
                    className="rounded-full px-3 py-1 text-xs font-semibold text-bp-slate hover:text-bp-navy"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveNumbers}
                    className="inline-flex items-center gap-1 rounded-full bg-bp-navy px-3.5 py-1 text-xs font-semibold text-white"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Update</span>
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Mini Mic Orb + Fix Number Pill */}
          <div className="relative mt-2 flex items-center justify-center">
            <MicOrb
              size="sm"
              isListening={isListening}
              onClick={handleToggleMiniMic}
              ariaLabel="Answer follow-up by voice"
            />
            <button
              type="button"
              onClick={() => setShowNumberEditor((v) => !v)}
              className="absolute right-0 bottom-1 inline-flex items-center gap-1.5 rounded-full bg-[#FDE68A] px-3 py-1.5 text-xs font-semibold text-bp-amberText shadow-sm transition-transform active:scale-95"
            >
              <Pencil className="h-3 w-3" />
              <span>Fix Number</span>
            </button>
          </div>

          {voiceFeedback && (
            <p className="mt-1 text-center text-xs font-medium text-bp-slate">
              {voiceFeedback}
            </p>
          )}

          {/* Full-width Emerald Lock & Send CTA */}
          <button
            type="button"
            onClick={() => {
              stopSpeaking();
              onLockAndSend(deal);
            }}
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-full bg-bp-emerald py-3.5 text-[15px] font-semibold text-white shadow-card transition-colors hover:bg-bp-emerald/95 active:scale-[0.99]"
          >
            <Lock className="h-4 w-4" />
            <span>Lock &amp; Send on WhatsApp</span>
            <MessageCircle className="h-4 w-4" />
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

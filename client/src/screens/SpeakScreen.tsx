import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  Handshake,
  Keyboard,
  Pencil,
  PlusCircle,
  Send,
  TrendingUp,
} from 'lucide-react';
import type { AppLanguage, EngineMode, JobRecord } from '../types/job';
import { parseDealHybrid } from '../engine/hybridRouter';
import {
  isSpeechRecognitionSupported,
  playConfirmChime,
  startSpeechRecognition,
  type SpeechController,
} from '../engine/speech';
import { MicOrb } from '../components/MicOrb';
import { QuickCheckSheet } from '../components/QuickCheckSheet';

interface SpeakScreenProps {
  language: AppLanguage;
  engineMode: EngineMode | null;
  isOffline?: boolean;
  onLockDeal: (finalDeal: JobRecord) => Promise<void> | void;
  onApplyAdvanceUpdate: (updateText: string) => Promise<void> | void;
  onAskEarnings: () => void;
}

const SUBTITLE_BY_LANG: Record<AppLanguage, string> = {
  'hi-IN': 'Boliye — kaam, rate aur advance batayein',
  'mr-IN': 'Bola — kaam, dar ani advance sanga',
  'en-IN': 'Speak the job, total deal, advance & due day',
};

const DEMO_DEAL_TRANSCRIPT =
  'Teen din ka hall painting, total 4500 rupaye, 1000 advance aaj mila, Sunday tak khatam';

const DEMO_ADVANCE_TRANSCRIPT =
  'Aaj 500 aur advance mila aur 600 ka extra balcony work kiya';

const WAVE_BARS = [0.4, 0.75, 1, 0.6, 0.85, 0.5, 0.9, 0.45];

export function SpeakScreen({
  language,
  engineMode,
  isOffline = false,
  onLockDeal,
  onApplyAdvanceUpdate,
  onAskEarnings,
}: SpeakScreenProps) {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [showTypeEditor, setShowTypeEditor] = useState(false);
  const [typedDraft, setTypedDraft] = useState('');
  const [activeDeal, setActiveDeal] = useState<JobRecord | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const speechCtrlRef = useRef<SpeechController | null>(null);

  useEffect(() => {
    return () => {
      speechCtrlRef.current?.abort();
    };
  }, []);

  const processTranscript = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean) return;

    setTranscript(clean);
    const parsed = await parseDealHybrid(clean, language, engineMode);
    playConfirmChime();
    setStatusNotice(null);
    setActiveDeal(parsed);
  };

  const handleToggleMic = () => {
    if (isListening) {
      speechCtrlRef.current?.stop();
      setIsListening(false);
      return;
    }

    setStatusNotice(null);

    if (!isSpeechRecognitionSupported()) {
      setShowTypeEditor(true);
      setStatusNotice('Voice mic is unavailable in this browser — type or tap New Deal.');
      return;
    }

    const ctrl = startSpeechRecognition({
      lang: language,
      continuous: false,
      onStart: () => {
        setIsListening(true);
        setTranscript('');
      },
      onInterim: (text) => setTranscript(text),
      onFinal: (text) => {
        setIsListening(false);
        processTranscript(text);
      },
      onError: (err) => {
        setIsListening(false);
        if (err === 'not-allowed' || err === 'service-not-allowed') {
          setShowTypeEditor(true);
          setStatusNotice('Microphone permission denied — use "Type or edit" below.');
        } else if (err !== 'aborted') {
          setShowTypeEditor(true);
          setStatusNotice('Could not hear clearly — try again or type your deal.');
        }
      },
      onEnd: () => setIsListening(false),
    });

    speechCtrlRef.current = ctrl;
  };

  const handleDemoNewDeal = () => {
    if (isListening) {
      speechCtrlRef.current?.abort();
      setIsListening(false);
    }
    setShowTypeEditor(false);
    setTypedDraft(DEMO_DEAL_TRANSCRIPT);
    processTranscript(DEMO_DEAL_TRANSCRIPT);
  };

  const handleDemoAddAdvance = () => {
    if (isListening) {
      speechCtrlRef.current?.abort();
      setIsListening(false);
    }
    setShowTypeEditor(false);
    setTranscript(DEMO_ADVANCE_TRANSCRIPT);
    setStatusNotice(null);
    void onApplyAdvanceUpdate(DEMO_ADVANCE_TRANSCRIPT);
  };

  const handleTypeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedDraft.trim()) return;
    setShowTypeEditor(false);
    processTranscript(typedDraft);
  };

  const handleLockAndSend = (finalDeal: JobRecord) => {
    setActiveDeal(null);
    setStatusNotice(null);
    void onLockDeal(finalDeal);
  };

  return (
    <div className="flex flex-1 flex-col items-center px-5 pb-6 pt-3">
      <div className="text-center">
        <h1 className="text-[25px] font-bold tracking-tight text-bp-navy">
          Speak naturally...
        </h1>
        <p className="mt-1 text-xs font-medium text-bp-slate">
          {SUBTITLE_BY_LANG[language]}
        </p>
      </div>

      {/* Central 96px Glowing Emerald Mic Orb */}
      <div className="my-4">
        <MicOrb
          size="lg"
          isListening={isListening}
          onClick={handleToggleMic}
          ariaLabel={isListening ? 'Stop recording deal' : 'Speak deal'}
        />
      </div>

      {/* Live Transcript Floating Card with Speech Bubble Pointer */}
      <div className="relative w-full rounded-2xl border border-bp-border/80 bg-white p-4 shadow-card">
        <span
          aria-hidden="true"
          className="absolute -top-2 left-1/2 h-3.5 w-3.5 -translate-x-1/2 rotate-45 border-l border-t border-bp-border/80 bg-white"
        />

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-bp-slate">
            {isListening ? 'Listening...' : 'Live transcript'}
          </span>
          <button
            type="button"
            onClick={() => {
              if (!showTypeEditor && !typedDraft && transcript) {
                setTypedDraft(transcript);
              }
              setShowTypeEditor((v) => !v);
            }}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold text-bp-emerald hover:bg-bp-mint"
          >
            {showTypeEditor ? (
              <Keyboard className="h-3 w-3" />
            ) : (
              <Pencil className="h-3 w-3" />
            )}
            <span>{showTypeEditor ? 'Close editor' : 'Type or edit'}</span>
          </button>
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-3">
          <p
            className={`min-h-[40px] flex-1 text-[14px] font-medium leading-snug ${
              transcript ? 'text-bp-navy' : 'text-bp-slate/75'
            }`}
          >
            {transcript || 'Hall painting, 3 days, ₹4,500, ₹1000 advance...'}
          </p>

          {/* Animated Waveform Bars */}
          <div
            aria-hidden="true"
            className="flex h-8 shrink-0 items-center gap-[3px]"
          >
            {WAVE_BARS.map((heightRatio, idx) => (
              <motion.span
                key={idx}
                className="w-[3px] rounded-full bg-bp-emerald"
                animate={
                  isListening
                    ? {
                        height: [
                          `${Math.round(heightRatio * 14)}px`,
                          `${Math.round(heightRatio * 28)}px`,
                          `${Math.round(heightRatio * 12)}px`,
                        ],
                      }
                    : { height: `${Math.round(heightRatio * 22)}px` }
                }
                transition={
                  isListening
                    ? {
                        duration: 0.65,
                        repeat: Infinity,
                        delay: idx * 0.08,
                        ease: 'easeInOut',
                      }
                    : { duration: 0.2 }
                }
              />
            ))}
          </div>
        </div>

        {/* Judge-friendly fallback / edit text box */}
        <AnimatePresence>
          {showTypeEditor && (
            <motion.form
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              onSubmit={handleTypeSubmit}
              className="mt-3 overflow-hidden border-t border-bp-border/70 pt-3"
            >
              <textarea
                rows={2}
                value={typedDraft}
                onChange={(e) => setTypedDraft(e.target.value)}
                placeholder="Type any Hinglish / Marathlish deal, e.g. sawa chaar hazar..."
                className="w-full resize-none rounded-xl border border-bp-border bg-bp-cream/60 px-3 py-2 text-sm text-bp-navy placeholder:text-bp-slate/60 focus:border-bp-emerald focus:outline-none"
              />
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[11px] text-bp-slate">
                  Try: &ldquo;sawa chaar hazar, kharchi 1000&rdquo;
                </span>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-full bg-bp-emerald px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-bp-emerald/95"
                >
                  <Send className="h-3 w-3" />
                  <span>Parse Deal</span>
                </button>
              </div>
            </motion.form>
          )}
        </AnimatePresence>
      </div>

      {/* Three 1-Click Quick-Demo Chips matching 01-speak.png */}
      <div className="mt-4 flex w-full flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={handleDemoNewDeal}
          className="inline-flex items-center gap-2 rounded-full border border-bp-border bg-white px-4 py-2 text-sm font-semibold text-bp-navy shadow-sm transition-transform hover:bg-bp-cream active:scale-95"
        >
          <Handshake className="h-4 w-4 text-bp-navy" />
          <span>New Deal</span>
        </button>

        <button
          type="button"
          onClick={handleDemoAddAdvance}
          className="inline-flex items-center gap-2 rounded-full border border-bp-border bg-white px-4 py-2 text-sm font-semibold text-bp-navy shadow-sm transition-transform hover:bg-bp-cream active:scale-95"
        >
          <PlusCircle className="h-4 w-4 text-bp-navy" />
          <span>Add Advance</span>
        </button>

        <button
          type="button"
          onClick={onAskEarnings}
          className="inline-flex items-center gap-2 rounded-full border border-bp-border bg-white px-4 py-2 text-sm font-semibold text-bp-navy shadow-sm transition-transform hover:bg-bp-cream active:scale-95"
        >
          <TrendingUp className="h-4 w-4 text-bp-navy" />
          <span>Ask Earnings</span>
        </button>

        {isOffline && (
          <span className="rounded-full bg-bp-amberBg px-3 py-1 text-[11px] font-semibold text-bp-amberText">
            Saved Offline
          </span>
        )}
      </div>

      {/* Inline status / Step 1 confirmation toast */}
      <AnimatePresence>
        {statusNotice && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="mt-3 flex w-full items-start gap-2 rounded-2xl border border-bp-emerald/25 bg-bp-mint/70 px-3.5 py-2.5 text-xs font-medium text-bp-mintText"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-bp-emerald" />
            <span>{statusNotice}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* QuickCheckSheet Slide-up Modal */}
      <AnimatePresence>
        {activeDeal && (
          <QuickCheckSheet
            deal={activeDeal}
            language={language}
            onUpdateDeal={setActiveDeal}
            onLockAndSend={handleLockAndSend}
            onClose={() => setActiveDeal(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

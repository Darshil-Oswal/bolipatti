import type { AppLanguage } from '../types/job';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
  message?: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((ev: Event) => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: ((ev: Event) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
    webkitAudioContext?: typeof AudioContext;
  }
}

export interface SpeechController {
  stop: () => void;
  abort: () => void;
}

export interface ListenCallbacks {
  lang: AppLanguage;
  continuous?: boolean;
  onStart?: () => void;
  onInterim?: (transcript: string) => void;
  onFinal?: (transcript: string) => void;
  onError?: (errorCode: string) => void;
  onEnd?: () => void;
}

export interface SpeakCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
}

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

// Warm up voices list asynchronously on load (Chrome/Edge populate getVoices() lazily)
let cachedVoices: SpeechSynthesisVoice[] = [];
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  const loadVoices = () => {
    try {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) {
        cachedVoices = list;
      }
    } catch {
      // Ignore
    }
  };
  loadVoices();
  window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
}

function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return [];
  try {
    const live = window.speechSynthesis.getVoices();
    if (live.length > 0) {
      cachedVoices = live;
    }
  } catch {
    // Ignore
  }
  return cachedVoices;
}

function scoreVoiceQuality(voice: SpeechSynthesisVoice): number {
  const name = voice.name.toLowerCase();
  let score = 0;
  if (name.includes('google')) score += 30;
  if (name.includes('natural')) score += 28;
  if (name.includes('online')) score += 20;
  if (name.includes('microsoft')) score += 10;
  if (voice.localService === false) score += 8;
  return score;
}

/**
 * Selects the highest-quality voice for hi-IN, mr-IN, or en-IN.
 * For mr-IN, if no Marathi voice is installed on the device, falls back to an hi-IN voice
 * so Devanagari Marathi text is spoken cleanly instead of being skipped by an English voice.
 */
function pickBestVoice(
  voices: SpeechSynthesisVoice[],
  lang: AppLanguage
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;

  const rank = (candidates: SpeechSynthesisVoice[]) =>
    [...candidates].sort((a, b) => scoreVoiceQuality(b) - scoreVoiceQuality(a))[0] ??
    null;

  const byTag = (prefix: string) =>
    voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(prefix));

  if (lang === 'mr-IN') {
    const mrExact = byTag('mr-in');
    if (mrExact.length > 0) return rank(mrExact);
    const mrAny = byTag('mr');
    if (mrAny.length > 0) return rank(mrAny);
    // Devanagari fallback: Hindi voice pronounces Devanagari Marathi cleanly
    const hiFallback = byTag('hi-in');
    if (hiFallback.length > 0) return rank(hiFallback);
    const hiAny = byTag('hi');
    if (hiAny.length > 0) return rank(hiAny);
    return null;
  }

  if (lang === 'en-IN') {
    const enIn = byTag('en-in');
    if (enIn.length > 0) return rank(enIn);
    const indiaNamed = voices.filter(
      (v) =>
        v.lang.toLowerCase().startsWith('en') &&
        /(india|neerja|prabhat|heera|ravi)/i.test(v.name)
    );
    if (indiaNamed.length > 0) return rank(indiaNamed);
    const enGb = byTag('en-gb');
    if (enGb.length > 0) return rank(enGb);
    const enAny = byTag('en');
    return rank(enAny);
  }

  // hi-IN
  const hiExact = byTag('hi-in');
  if (hiExact.length > 0) return rank(hiExact);
  const hiAny = byTag('hi');
  return rank(hiAny);
}

/**
 * Starts browser speech recognition safely for hi-IN / mr-IN / en-IN.
 * Automatically retries mr-IN with hi-IN if the browser lacks native mr-IN STT support.
 */
export function startSpeechRecognition(
  callbacks: ListenCallbacks
): SpeechController | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.('unsupported');
    return null;
  }

  let activeInstance: SpeechRecognitionLike | null = null;
  let manuallyStopped = false;
  let retriedFallback = false;

  const launch = (recognitionLang: AppLanguage) => {
    try {
      const recognition = new Ctor();
      activeInstance = recognition;
      recognition.lang = recognitionLang;
      recognition.continuous = callbacks.continuous ?? false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 3;

      let finalBuffer = '';
      let latestInterim = '';
      let finalDispatched = false;

      const emitFinal = (text: string) => {
        const clean = text.trim();
        if (!clean || finalDispatched) return;
        finalDispatched = true;
        callbacks.onFinal?.(clean);
      };

      recognition.onstart = () => {
        callbacks.onStart?.();
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        const finals: string[] = [];
        const interims: string[] = [];

        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = (result[0]?.transcript ?? '').trim();
          if (!text) continue;
          if (result.isFinal) {
            finals.push(text);
          } else {
            interims.push(text);
          }
        }

        finalBuffer = finals.join(' ').trim();
        latestInterim = interims.join(' ').trim();

        const combined = [finalBuffer, latestInterim].filter(Boolean).join(' ').trim();
        if (combined) {
          callbacks.onInterim?.(combined);
        }
        if (finalBuffer && !callbacks.continuous) {
          emitFinal(finalBuffer);
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (
          event.error === 'language-not-supported' &&
          recognitionLang === 'mr-IN' &&
          !retriedFallback &&
          !manuallyStopped
        ) {
          retriedFallback = true;
          launch('hi-IN');
          return;
        }

        const pending = (finalBuffer || latestInterim).trim();
        if (pending && (event.error === 'aborted' || event.error === 'no-speech')) {
          return;
        }
        callbacks.onError?.(event.error || 'recognition_error');
      };

      recognition.onend = () => {
        if (retriedFallback && activeInstance !== recognition) {
          return;
        }
        const fallbackText = (finalBuffer || latestInterim).trim();
        if (fallbackText && !finalDispatched) {
          emitFinal(fallbackText);
        }
        callbacks.onEnd?.();
      };

      recognition.start();
    } catch {
      callbacks.onError?.('start_failed');
    }
  };

  launch(callbacks.lang);

  return {
    stop: () => {
      manuallyStopped = true;
      try {
        activeInstance?.stop();
      } catch {
        // Ignore stop errors if already ended
      }
    },
    abort: () => {
      manuallyStopped = true;
      try {
        activeInstance?.abort();
      } catch {
        // Ignore abort errors
      }
    },
  };
}

let activeUtterance: SpeechSynthesisUtterance | null = null;
let speechGeneration = 0;

/**
 * Speaks short prompts aloud using Web Speech Synthesis, cancelling prior utterances.
 * Selects the best natural voice per language (falling back cleanly to hi-IN Devanagari
 * if mr-IN TTS is absent on the OS) and retains the utterance ref until finished.
 */
export function speakText(
  text: string,
  lang: AppLanguage,
  callbacks?: SpeakCallbacks
): void {
  if (!isSpeechSynthesisSupported() || !text.trim()) {
    callbacks?.onEnd?.();
    return;
  }

  speechGeneration += 1;
  const currentGen = speechGeneration;

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    activeUtterance = utterance;

    const voices = getAvailableVoices();
    const bestVoice = pickBestVoice(voices, lang);
    if (bestVoice) {
      utterance.voice = bestVoice;
      utterance.lang = bestVoice.lang;
    } else {
      utterance.lang = lang;
    }

    utterance.rate = lang === 'mr-IN' ? 0.94 : lang === 'en-IN' ? 0.96 : 0.98;
    utterance.pitch = 1;

    let finished = false;
    const finish = () => {
      if (finished || currentGen !== speechGeneration) return;
      finished = true;
      if (activeUtterance === utterance) {
        activeUtterance = null;
      }
      callbacks?.onEnd?.();
    };

    utterance.onstart = () => {
      if (currentGen !== speechGeneration) return;
      callbacks?.onStart?.();
    };
    utterance.onend = finish;
    utterance.onerror = finish;

    synth.speak(utterance);
  } catch {
    callbacks?.onEnd?.();
  }
}

export function stopSpeaking(): void {
  speechGeneration += 1;
  activeUtterance = null;
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore
  }
}

/**
 * Plays a gentle 150ms confirmation chime via Web Audio API.
 */
export function playConfirmChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.15);

    osc.onended = () => {
      ctx.close().catch(() => {});
    };
  } catch {
    // Audio playback may be blocked prior to gesture or unsupported
  }
}

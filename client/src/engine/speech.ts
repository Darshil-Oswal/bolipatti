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

export type VoiceEngineKind = 'web_speech' | 'cloud_audio';

export interface SpeechController {
  stop: () => void;
  abort: () => void;
}

export interface ListenCallbacks {
  lang: AppLanguage;
  continuous?: boolean;
  silenceTimeoutMs?: number;
  allowCloudAudioFallback?: boolean;
  onStart?: () => void;
  onModeChange?: (mode: VoiceEngineKind) => void;
  onVolume?: (level: number) => void;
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

function isBraveBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return Boolean((navigator as { brave?: unknown }).brave);
}

export function isSecureMicContext(): boolean {
  if (typeof window === 'undefined') return true;
  if (window.isSecureContext) return true;
  const host = window.location?.hostname ?? '';
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function getBrowserSpeechHint(allowCloudAudioFallback = false): string | null {
  if (typeof navigator === 'undefined') return null;
  if (!isSecureMicContext()) {
    return 'Voice mic is blocked on plain HTTP IP URLs — use http://localhost:3000 or an HTTPS Vercel link, or tap "Type or edit".';
  }
  if (isBraveBrowser()) {
    return allowCloudAudioFallback
      ? 'Brave blocks browser Speech API — BoliPatti will use AI Voice recording fallback automatically.'
      : 'Brave blocks Chrome Voice Recognition — open in Google Chrome, add GEMINI_API_KEY, or tap "Type or edit".';
  }
  if (!isSpeechRecognitionSupported()) {
    return allowCloudAudioFallback
      ? 'Browser lacks Web Speech API — BoliPatti will use AI Voice recording fallback when you tap the mic.'
      : 'Live voice mic works best in Google Chrome or Edge — tap "Type or edit" below anytime.';
  }
  const ua = navigator.userAgent || '';
  if (/Firefox|FxiOS/i.test(ua)) {
    return allowCloudAudioFallback
      ? 'Firefox uses AI Voice recording fallback — tap the mic to record.'
      : 'Firefox has limited SpeechRecognition — use Chrome/Edge or tap "Type or edit" anytime.';
  }
  if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|CriOS|Android/i.test(ua)) {
    return allowCloudAudioFallback
      ? 'Safari may use AI Voice recording fallback for Hinglish/Devanagari.'
      : 'Safari may cut off Hinglish/Devanagari speech — Chrome or "Type or edit" works best.';
  }
  return null;
}

export function formatSpeechErrorMessage(
  errorCode: string,
  allowCloudAudioFallback = false
): string {
  switch (errorCode) {
    case 'insecure-context':
      return 'Browser blocked microphone because this URL is not HTTPS/localhost. Open localhost or your HTTPS link, or use Type.';
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied — click the lock/mic icon in your browser address bar, set Microphone to Allow, then tap the orb again.';
    case 'audio-capture':
      return 'No working microphone found — plug in or enable a mic in OS Sound settings, then try again.';
    case 'network':
      return allowCloudAudioFallback
        ? 'Could not reach speech server — check your internet connection or use Type below.'
        : 'Browser speech service returned a network error (common in Brave, offline mode, VPNs, or Edge Privacy Speech off). Open in Chrome online, add GEMINI_API_KEY, or type below.';
    case 'language-not-supported':
      return 'Selected speech language is unavailable on this device — switch language (HI/EN) or type below.';
    case 'unsupported':
      return 'Live voice mic is unavailable in this browser — use Google Chrome or tap Type below.';
    case 'cloud_stt_failed':
      return 'Could not transcribe audio clip cleanly — speak close to the mic or type below.';
    case 'no-speech':
      return 'No speech detected — check that your mic is unmuted, speak clearly, and try again.';
    default:
      return 'Could not capture voice clearly — please try again or tap Type.';
  }
}

/**
 * Deduplicates overlapping/cumulative SpeechRecognition segments (notably Chrome Android's
 * `continuous = true` bug where newer results repeat earlier transcript prefixes).
 */
export function mergeSpeechSegments(segments: string[]): string {
  const merged: string[] = [];

  for (const rawSeg of segments) {
    const seg = rawSeg.trim().replace(/\s+/g, ' ');
    if (!seg) continue;

    if (merged.length === 0) {
      merged.push(seg);
      continue;
    }

    const prev = merged[merged.length - 1];
    const prevLower = prev.toLowerCase();
    const segLower = seg.toLowerCase();

    if (prevLower === segLower || prevLower.endsWith(segLower)) {
      continue;
    }

    if (segLower.startsWith(prevLower)) {
      merged[merged.length - 1] = seg;
      continue;
    }

    // Check word-level suffix/prefix overlap (e.g. ["25000 ka", "ka kul kaam"] -> "25000 ka kul kaam")
    const prevWords = prev.split(' ');
    const segWords = seg.split(' ');
    const maxOverlap = Math.min(4, prevWords.length, segWords.length);
    let overlapLen = 0;

    for (let k = maxOverlap; k >= 1; k -= 1) {
      const suffix = prevWords.slice(-k).join(' ').toLowerCase();
      const prefix = segWords.slice(0, k).join(' ').toLowerCase();
      if (suffix === prefix) {
        overlapLen = k;
        break;
      }
    }

    if (overlapLen > 0) {
      const remaining = segWords.slice(overlapLen).join(' ');
      if (remaining) {
        merged[merged.length - 1] = `${prev} ${remaining}`.trim();
      }
    } else if (/\d{1,3}$/.test(prev) && /^000(?:\b|$)/.test(seg)) {
      // Join Chrome en-IN split thousands token (e.g. "... of 25" + "000" -> "... of 25000")
      merged[merged.length - 1] = `${prev}${seg}`;
    } else {
      merged.push(seg);
    }
  }

  return merged.join(' ').trim();
}

function getLanguageFallbackChain(lang: AppLanguage): string[] {
  if (lang === 'mr-IN') return ['mr-IN', 'hi-IN', 'en-IN'];
  if (lang === 'hi-IN') return ['hi-IN', 'en-IN', 'en-US'];
  return ['en-IN', 'en-US'];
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
    const enAny = byTag('en');
    return rank(enAny);
  }

  const hiExact = byTag('hi-in');
  if (hiExact.length > 0) return rank(hiExact);
  const hiAny = byTag('hi');
  return rank(hiAny);
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function transcribeRecordedAudioBlob(
  blob: Blob,
  language: AppLanguage
): Promise<string | null> {
  try {
    const audioBase64 = await blobToBase64(blob);
    const resp = await fetch('/api/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64,
        mimeType: blob.type || 'audio/webm',
        language,
      }),
    });
    const ct = resp.headers?.get('content-type') || '';
    if (!resp.ok || !ct.includes('application/json')) return null;
    const data = (await resp.json()) as { ok?: boolean; transcript?: string };
    if (data.ok && typeof data.transcript === 'string' && data.transcript.trim()) {
      return data.transcript.trim();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Starts browser speech recognition safely for hi-IN / mr-IN / en-IN:
 * - Validates secure origin (`localhost` / HTTPS) before failing obscurely
 * - Keeps synchronous click activation gesture when launching Web Speech API
 * - Probes hardware microphone volume (`onVolume`) cleanly without blocking Web Speech
 * - Deduplicates Android Chrome cumulative `continuous = true` results (`mergeSpeechSegments`)
 * - Auto-restarts seamlessly across premature Chrome `onend`/`no-speech` pauses until 2.5s real silence
 * - Falls back automatically to `MediaRecorder` -> `/api/transcribe` when `allowCloudAudioFallback` is enabled
 */
export function startSpeechRecognition(
  callbacks: ListenCallbacks
): SpeechController | null {
  if (!isSecureMicContext()) {
    callbacks.onError?.('insecure-context');
    return null;
  }

  const Ctor = getSpeechRecognitionCtor();
  const allowCloudFallback = Boolean(callbacks.allowCloudAudioFallback);
  const canUseMediaRecorder =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined';

  if (!Ctor && !(allowCloudFallback && canUseMediaRecorder)) {
    callbacks.onError?.('unsupported');
    return null;
  }

  const continuousMode = callbacks.continuous ?? true;
  const silenceMs = callbacks.silenceTimeoutMs ?? 2500;
  const idleMs = 10000;
  const languageChain = getLanguageFallbackChain(callbacks.lang);

  let activeInstance: SpeechRecognitionLike | null = null;
  let manuallyStopped = false;
  let aborted = false;
  let finalDispatched = false;
  let startedNotified = false;
  let langChainIdx = 0;
  let restartsLeft = 8;
  let retriedWithoutStream = false;

  let silenceTimer: number | null = null;
  let idleTimer: number | null = null;
  let restartTimer: number | null = null;
  let manualStopFlushTimer: number | null = null;
  let startDelayTimer: number | null = null;

  const startedAt = Date.now();
  let lastSpeechAt = 0;
  let hasReceivedSpeech = false;
  let committedChunks: string[] = [];
  let currentFinals: string[] = [];
  let currentInterims: string[] = [];
  let accumulatedText = '';

  // Auxiliary real-mic stream + VU analyser + optional cloud MediaRecorder
  let activeMode: VoiceEngineKind = Ctor ? 'web_speech' : 'cloud_audio';
  let micStream: MediaStream | null = null;
  let audioCtx: AudioContext | null = null;
  let volumePollTimer: number | null = null;
  let mediaRecorder: MediaRecorder | null = null;
  let recordedChunks: Blob[] = [];
  let recorderStopped = false;
  let cloudVadSpoken = false;
  let cloudVadLastSpeechAt = Date.now();

  const clearTimers = () => {
    if (silenceTimer !== null) {
      window.clearTimeout(silenceTimer);
      silenceTimer = null;
    }
    if (idleTimer !== null) {
      window.clearTimeout(idleTimer);
      idleTimer = null;
    }
    if (restartTimer !== null) {
      window.clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (manualStopFlushTimer !== null) {
      window.clearTimeout(manualStopFlushTimer);
      manualStopFlushTimer = null;
    }
    if (startDelayTimer !== null) {
      window.clearTimeout(startDelayTimer);
      startDelayTimer = null;
    }
  };

  const releaseAuxAudio = () => {
    if (volumePollTimer !== null) {
      window.clearInterval(volumePollTimer);
      volumePollTimer = null;
    }
    callbacks.onVolume?.(0);
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try {
        mediaRecorder.stop();
      } catch {
        // Ignore recorder stop errors
      }
    }
    mediaRecorder = null;
    if (audioCtx) {
      try {
        void audioCtx.close();
      } catch {
        // Ignore AudioContext close error
      }
      audioCtx = null;
    }
    if (micStream) {
      for (const track of micStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop error
        }
      }
      micStream = null;
    }
  };

  const emitFinal = (text: string) => {
    const clean = text.trim().replace(/\s+/g, ' ');
    if (!clean || finalDispatched || aborted) return;
    finalDispatched = true;
    clearTimers();
    releaseAuxAudio();
    callbacks.onFinal?.(clean);
  };

  const emitErrorAndEnd = (code: string) => {
    if (finalDispatched || aborted) return;
    finalDispatched = true;
    clearTimers();
    releaseAuxAudio();
    callbacks.onError?.(code);
    callbacks.onEnd?.();
  };

  const notifyStartedOnce = () => {
    if (startedNotified) return;
    startedNotified = true;
    callbacks.onModeChange?.(activeMode);
    callbacks.onStart?.();
  };

  const finishCloudAudioRecording = () => {
    if (recorderStopped || !mediaRecorder) return;
    recorderStopped = true;
    clearTimers();

    const recorder = mediaRecorder;
    recorder.onstop = async () => {
      const mimeType = recorder.mimeType || recordedChunks[0]?.type || 'audio/webm';
      const blob = new Blob(recordedChunks, { type: mimeType });
      releaseAuxAudio();

      if (aborted || blob.size < 400) {
        if (!aborted) emitErrorAndEnd('no-speech');
        return;
      }

      callbacks.onInterim?.('Transcribing voice...');
      const transcript = await transcribeRecordedAudioBlob(blob, callbacks.lang);
      if (aborted) return;

      if (transcript) {
        emitFinal(transcript);
        callbacks.onEnd?.();
      } else {
        emitErrorAndEnd('cloud_stt_failed');
      }
    };

    try {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    } catch {
      emitErrorAndEnd('cloud_stt_failed');
    }
  };

  const initAuxMicMonitor = async (startCloudRecorderImmediately: boolean) => {
    if (
      aborted ||
      finalDispatched ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (aborted || finalDispatched || manuallyStopped) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      micStream = stream;

      // Live RMS volume meter via Web Audio AnalyserNode
      const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
      if (AudioCtx) {
        try {
          audioCtx = new AudioCtx();
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 512;
          source.connect(analyser);
          const dataArray = new Uint8Array(analyser.frequencyBinCount);

          volumePollTimer = window.setInterval(() => {
            if (aborted || finalDispatched) return;
            analyser.getByteTimeDomainData(dataArray);
            let sumSq = 0;
            for (let i = 0; i < dataArray.length; i += 1) {
              const norm = (dataArray[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / dataArray.length);
            const scaled = Math.min(1, Math.max(0, rms * 4.2));
            callbacks.onVolume?.(scaled);

            // Cloud audio VAD auto-stop after 2.5s post-speech silence
            if (activeMode === 'cloud_audio' && !recorderStopped) {
              if (rms > 0.025) {
                cloudVadSpoken = true;
                cloudVadLastSpeechAt = Date.now();
              } else if (cloudVadSpoken && Date.now() - cloudVadLastSpeechAt >= silenceMs) {
                finishCloudAudioRecording();
              }
            }
          }, 70);
        } catch {
          // Non-fatal if AudioContext unavailable
        }
      }

      if ((allowCloudFallback || startCloudRecorderImmediately) && typeof MediaRecorder !== 'undefined') {
        try {
          const mimeCandidates = [
            'audio/webm;codecs=opus',
            'audio/webm',
            'audio/mp4',
          ];
          const supportedMime = mimeCandidates.find((m) =>
            MediaRecorder.isTypeSupported?.(m)
          );
          const recorder = supportedMime
            ? new MediaRecorder(stream, { mimeType: supportedMime })
            : new MediaRecorder(stream);
          mediaRecorder = recorder;
          recordedChunks = [];
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              recordedChunks.push(ev.data);
            }
          };
          recorder.start(250);

          if (startCloudRecorderImmediately) {
            activeMode = 'cloud_audio';
            notifyStartedOnce();
            cloudVadLastSpeechAt = Date.now();
            idleTimer = window.setTimeout(() => {
              if (activeMode === 'cloud_audio' && !cloudVadSpoken && !recorderStopped) {
                finishCloudAudioRecording();
              }
            }, idleMs);
          }
        } catch {
          if (startCloudRecorderImmediately) {
            emitErrorAndEnd('unsupported');
          }
        }
      }
    } catch (err) {
      const errName = (err as Error)?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        try {
          activeInstance?.abort();
        } catch {
          // Ignore
        }
        emitErrorAndEnd('not-allowed');
      } else if (startCloudRecorderImmediately) {
        emitErrorAndEnd(errName === 'NotFoundError' ? 'audio-capture' : 'unsupported');
      }
    }
  };

  const switchToCloudAudioMode = (): boolean => {
    if (!allowCloudFallback || !canUseMediaRecorder || activeMode === 'cloud_audio') {
      return false;
    }
    activeMode = 'cloud_audio';
    try {
      activeInstance?.abort();
    } catch {
      // Ignore
    }
    activeInstance = null;
    callbacks.onModeChange?.('cloud_audio');

    if (mediaRecorder && mediaRecorder.state === 'recording') {
      notifyStartedOnce();
      cloudVadLastSpeechAt = Date.now();
      return true;
    }
    void initAuxMicMonitor(true);
    return true;
  };

  const resetSilenceDebounce = () => {
    if (idleTimer !== null) {
      window.clearTimeout(idleTimer);
      idleTimer = null;
    }
    if (silenceTimer !== null) {
      window.clearTimeout(silenceTimer);
      silenceTimer = null;
    }
    if (continuousMode) {
      silenceTimer = window.setTimeout(() => {
        if (aborted || finalDispatched) return;
        manuallyStopped = true;
        if (activeMode === 'cloud_audio') {
          finishCloudAudioRecording();
          return;
        }
        try {
          activeInstance?.stop();
        } catch {
          // Handled by flush timer
        }
        manualStopFlushTimer = window.setTimeout(() => {
          if (accumulatedText.trim() && !finalDispatched) {
            emitFinal(accumulatedText);
            callbacks.onEnd?.();
          }
        }, 700);
      }, silenceMs);
    }
  };

  const launchWebSpeech = (langTag: string) => {
    if (!Ctor || aborted || finalDispatched || activeMode === 'cloud_audio') return;

    try {
      const recognition = new Ctor();
      activeInstance = recognition;

      recognition.lang = langTag;
      recognition.continuous = continuousMode;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      currentFinals = [];
      currentInterims = [];
      let sessionPeakText = '';

      recognition.onstart = () => {
        if (activeInstance !== recognition || aborted) return;
        notifyStartedOnce();
        // NEVER open getUserMedia alongside Web Speech: on Android, Chrome's getUserMedia
        // steals the hardware mic and triggers "Speech recognition and synthesis from Google cannot record now".
        if (continuousMode && !hasReceivedSpeech && idleTimer === null) {
          const remainingIdle = Math.max(2500, idleMs - (Date.now() - startedAt));
          idleTimer = window.setTimeout(() => {
            if (!hasReceivedSpeech && !accumulatedText.trim() && !finalDispatched) {
              manuallyStopped = true;
              try {
                recognition.stop();
              } catch {
                emitErrorAndEnd('no-speech');
              }
            }
          }, remainingIdle);
        }
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        if (activeInstance !== recognition || aborted) return;

        const finals: string[] = [];
        const interims: string[] = [];

        for (let i = 0; i < event.results.length; i += 1) {
          const res = event.results[i];
          const text = (res[0]?.transcript ?? '').trim();
          if (!text) continue;
          if (res.isFinal) {
            finals.push(text);
          } else {
            interims.push(text);
          }
        }

        // Preserve ALL active interim segments rather than only the last element
        currentFinals = finals;
        currentInterims = interims;

        const sessionText = mergeSpeechSegments([...currentFinals, ...currentInterims]);
        if (finals.length === 0 && sessionPeakText && sessionText) {
          const peakWords = sessionPeakText.toLowerCase().split(/\s+/).filter(Boolean);
          const nextWords = sessionText.toLowerCase().split(/\s+/).filter(Boolean);
          const peakSet = new Set(peakWords);
          const hasWordOverlap = nextWords.some((w) => peakSet.has(w));
          if (
            peakWords.length >= 3 &&
            nextWords.length <= peakWords.length - 2 &&
            !hasWordOverlap
          ) {
            // Browser cleared its unfinalized buffer mid-utterance (e.g. Android en-IN split): commit peak first
            const preserved = mergeSpeechSegments([...committedChunks, sessionPeakText]);
            committedChunks = preserved ? [preserved] : committedChunks;
            sessionPeakText = sessionText;
          }
        }

        if (sessionText && sessionText.split(/\s+/).length >= sessionPeakText.split(/\s+/).filter(Boolean).length) {
          sessionPeakText = sessionText;
        }

        const allPieces = [
          ...committedChunks,
          ...currentFinals,
          ...currentInterims,
        ];
        const combined = mergeSpeechSegments(allPieces);

        if (combined) {
          hasReceivedSpeech = true;
          lastSpeechAt = Date.now();
          accumulatedText = combined;
          callbacks.onInterim?.(combined);
          resetSilenceDebounce();
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        if (activeInstance !== recognition || aborted || finalDispatched) return;
        const code = event.error || 'recognition_error';

        if (code === 'language-not-supported' && langChainIdx + 1 < languageChain.length) {
          langChainIdx += 1;
          activeInstance = null;
          launchWebSpeech(languageChain[langChainIdx]);
          return;
        }

        if (code === 'audio-capture' && micStream && !retriedWithoutStream) {
          retriedWithoutStream = true;
          releaseAuxAudio();
          activeInstance = null;
          launchWebSpeech(languageChain[langChainIdx]);
          return;
        }

        if (
          (code === 'network' || code === 'service-not-allowed' || code === 'language-not-supported') &&
          switchToCloudAudioMode()
        ) {
          return;
        }

        if (code === 'no-speech' && !manuallyStopped) {
          const elapsed = Date.now() - startedAt;
          const withinPreSpeechIdle = !hasReceivedSpeech && elapsed < idleMs - 1200;
          const withinPostSpeechPause =
            hasReceivedSpeech && Date.now() - lastSpeechAt < silenceMs - 200;
          if ((withinPreSpeechIdle || withinPostSpeechPause) && restartsLeft > 0) {
            // Let onend handle seamless restart
            return;
          }
        }

        if (code === 'aborted' && (manuallyStopped || accumulatedText.trim())) {
          return;
        }

        emitErrorAndEnd(code);
      };

      recognition.onend = () => {
        if (activeInstance !== recognition || aborted || finalDispatched || activeMode === 'cloud_audio') {
          return;
        }

        // Persist finalized AND active interim segments across restarts without losing words
        const endingPieces = [
          ...committedChunks,
          ...currentFinals,
          ...currentInterims,
        ];
        const combinedNow = mergeSpeechSegments(endingPieces);
        if (combinedNow) {
          committedChunks = [combinedNow];
          accumulatedText = combinedNow;
        }

        const now = Date.now();
        const silenceRestartWindow = Math.max(0, silenceMs - Math.min(250, silenceMs * 0.25));
        const stillWaitingSilence =
          continuousMode &&
          !manuallyStopped &&
          restartsLeft > 0 &&
          ((hasReceivedSpeech && now - lastSpeechAt < silenceRestartWindow) ||
            (!hasReceivedSpeech && now - startedAt < idleMs - 1200));

        if (stillWaitingSilence) {
          restartsLeft -= 1;
          const isAndroid =
            typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
          const restartDelayMs = isAndroid ? 240 : 60;
          restartTimer = window.setTimeout(() => {
            if (!aborted && !manuallyStopped && !finalDispatched) {
              launchWebSpeech(languageChain[langChainIdx]);
            }
          }, restartDelayMs);
          return;
        }

        clearTimers();
        releaseAuxAudio();

        const finalOut = accumulatedText.trim();
        if (finalOut) {
          emitFinal(finalOut);
          callbacks.onEnd?.();
        } else {
          emitErrorAndEnd('no-speech');
        }
      };

      recognition.start();
    } catch {
      if (!switchToCloudAudioMode()) {
        emitErrorAndEnd('start_failed');
      }
    }
  };

  if (Ctor) {
    // Only delay if TTS is actively speaking right now (prevents Chrome TTS/mic hardware clash)
    let ttsActive = false;
    if (isSpeechSynthesisSupported()) {
      try {
        ttsActive =
          window.speechSynthesis.speaking || window.speechSynthesis.pending;
        if (ttsActive) {
          window.speechSynthesis.cancel();
        }
      } catch {
        ttsActive = false;
      }
    }

    if (ttsActive) {
      startDelayTimer = window.setTimeout(() => {
        launchWebSpeech(languageChain[0]);
      }, 260);
    } else {
      // Synchronous on user click stack so browser user-activation gesture is preserved
      launchWebSpeech(languageChain[0]);
    }
  } else {
    void initAuxMicMonitor(true);
  }

  return {
    stop: () => {
      manuallyStopped = true;
      if (silenceTimer !== null) {
        window.clearTimeout(silenceTimer);
        silenceTimer = null;
      }
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (activeMode === 'cloud_audio') {
        finishCloudAudioRecording();
        return;
      }
      try {
        activeInstance?.stop();
      } catch {
        // Ignore if already ended
      }
      if (!finalDispatched) {
        manualStopFlushTimer = window.setTimeout(() => {
          if (finalDispatched || aborted) return;
          const out = accumulatedText.trim();
          if (out) {
            emitFinal(out);
            callbacks.onEnd?.();
          } else {
            emitErrorAndEnd('no-speech');
          }
        }, 850);
      }
    },
    abort: () => {
      aborted = true;
      manuallyStopped = true;
      clearTimers();
      try {
        activeInstance?.abort();
      } catch {
        // Ignore abort errors
      }
      activeInstance = null;
      releaseAuxAudio();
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
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + 0.17);
    window.setTimeout(() => {
      void ctx.close();
    }, 300);
  } catch {
    // Ignore audio context autoplay restrictions
  }
}

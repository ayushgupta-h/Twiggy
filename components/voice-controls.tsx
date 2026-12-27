"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX } from "lucide-react";
import {
  formatForSpeech,
  selectPreferredFemaleIndianVoice,
  type VoiceLanguageMode,
} from "@/src/domain/speech";
import {
  detectBargeIn,
  detectWakeWord,
  normalizeVoiceTranscript,
  pickBestSpeechAlternative,
} from "@/src/domain/transliterate";

export type VoiceFlowState =
  | "idle"
  | "listening"
  | "transcribing"
  | "thinking"
  | "speaking";

interface SpeechRecognitionResultEvent {
  resultIndex?: number;
  results: ArrayLike<
    ArrayLike<{ transcript: string }> & { isFinal?: boolean }
  >;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onspeechstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

const DEFAULT_IDLE_BARS = [0.22, 0.34, 0.48, 0.56, 0.48, 0.34, 0.22];
const SILENCE_THRESHOLD_RMS = 0.028;
const SILENCE_STOP_MS = 1800;
const NO_SPEECH_TIMEOUT_MS = 10000;
const MAX_RECORDING_MS = 20000;

let activeSpeechGen = 0;

export function stopActiveSpeech(audioRef: { current: HTMLAudioElement | null }) {
  activeSpeechGen += 1;
  if (audioRef.current) {
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    audioRef.current = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * 100% free browser speech synthesis preferring female Indian voices
 * (e.g. Microsoft Neerja/Heera/Swara, Google Hindi, Veena, Lekha, Aditi)
 * and avoiding male voices (Prabhat/Ravi/Madhur/Rishi).
 */
export function speakWithIndianWebSpeech(
  text: string,
  onEnd?: () => void,
): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) {
    onEnd?.();
    return;
  }
  const clean = text.trim();
  if (!clean) {
    onEnd?.();
    return;
  }

  const myGen = ++activeSpeechGen;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(clean);
  const { voice, isConfirmedFemale } = selectPreferredFemaleIndianVoice(
    window.speechSynthesis.getVoices(),
    clean,
  );
  if (voice) {
    utter.voice = voice;
    utter.lang = voice.lang || (/[\u0900-\u097F]/.test(clean) ? "hi-IN" : "en-IN");
  } else {
    utter.lang = /[\u0900-\u097F]/.test(clean) ? "hi-IN" : "en-IN";
  }
  utter.rate = 1.02;
  utter.pitch = isConfirmedFemale ? 1.04 : 1.15;

  let finished = false;
  const finish = () => {
    if (finished || myGen !== activeSpeechGen) return;
    finished = true;
    onEnd?.();
  };
  utter.onend = finish;
  utter.onerror = finish;
  window.speechSynthesis.speak(utter);
}

export async function speakTextWithFallback(
  markdown: string,
  audioRef: { current: HTMLAudioElement | null },
  onEnd?: () => void,
): Promise<void> {
  stopActiveSpeech(audioRef);
  const spoken = formatForSpeech(markdown);
  if (!spoken) {
    onEnd?.();
    return;
  }
  speakWithIndianWebSpeech(spoken, onEnd);
}

export type SttEngine = "gnani-prisma-v3" | "groq" | "browser";

export interface VoiceFlowController {
  continuousMode: boolean;
  flowState: VoiceFlowState;
  levels: number[];
  interimTranscript: string;
  sttEngine: SttEngine;
  voiceLang: VoiceLanguageMode;
  wakeWordEnabled: boolean;
  wakeWordListening: boolean;
  micError: string | null;
  toggleWakeWord: () => void;
  toggleVoiceLang: () => void;
  setFlowState: (s: VoiceFlowState) => void;
  toggleContinuousMode: () => void;
  startListening: () => void;
  stopListening: () => void;
  finishRecordingNow: () => void;
  endVoiceMode: () => void;
}

function playWakeChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.08); // A5
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.23);
    window.setTimeout(() => void ctx.close().catch(() => {}), 350);
  } catch {
    // ignore audio chime errors
  }
}

export function useVoiceFlow({
  onTranscript,
  onBargeIn,
}: {
  onTranscript: (text: string) => void;
  onBargeIn: () => void;
}): VoiceFlowController {
  const [continuousMode, setContinuousMode] = useState(false);
  const [flowState, setFlowState] = useState<VoiceFlowState>("idle");
  const [levels, setLevels] = useState<number[]>(DEFAULT_IDLE_BARS);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [sttEngine, setSttEngine] = useState<SttEngine>("browser");
  const [voiceLang, setVoiceLang] = useState<VoiceLanguageMode>("hinglish");
  const [wakeWordEnabled, setWakeWordEnabled] = useState(true);
  const [wakeWordListening, setWakeWordListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);

  const continuousModeRef = useRef(false);
  const flowStateRef = useRef<VoiceFlowState>("idle");
  const voiceLangRef = useRef<VoiceLanguageMode>("hinglish");
  const wakeWordEnabledRef = useRef(true);
  const wakeRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const wakeRestartTimerRef = useRef<number | null>(null);
  const bargeRecRef = useRef<SpeechRecognitionInstance | null>(null);
  const bargeStartTimerRef = useRef<number | null>(null);
  const bargeRestartTimerRef = useRef<number | null>(null);
  const continuousRestartTimerRef = useRef<number | null>(null);
  const retryBackoffMsRef = useRef(200);
  const handoffTimerRef = useRef<number | null>(null);
  const unmountedRef = useRef(false);
  const serverSttProviderRef = useRef<SttEngine | null>(null);
  const preferBrowserRef = useRef(false);
  const manualFinishRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const silenceTimerRef = useRef<number | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const synthWaveTimerRef = useRef<number | null>(null);
  const isStoppingRef = useRef(false);
  const onTranscriptRef = useRef(onTranscript);
  const onBargeInRef = useRef(onBargeIn);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);
  useEffect(() => {
    onBargeInRef.current = onBargeIn;
  }, [onBargeIn]);
  useEffect(() => {
    continuousModeRef.current = continuousMode;
  }, [continuousMode]);
  useEffect(() => {
    flowStateRef.current = flowState;
  }, [flowState]);
  useEffect(() => {
    voiceLangRef.current = voiceLang;
  }, [voiceLang]);
  useEffect(() => {
    wakeWordEnabledRef.current = wakeWordEnabled;
  }, [wakeWordEnabled]);

  const stopWakeListener = useCallback(() => {
    if (wakeRestartTimerRef.current !== null) {
      window.clearTimeout(wakeRestartTimerRef.current);
      wakeRestartTimerRef.current = null;
    }
    if (wakeRecRef.current) {
      try {
        wakeRecRef.current.onend = null;
        wakeRecRef.current.onerror = null;
        wakeRecRef.current.onresult = null;
        wakeRecRef.current.abort?.();
        wakeRecRef.current.stop();
      } catch {
        // ignore
      }
      wakeRecRef.current = null;
    }
    setWakeWordListening(false);
  }, []);

  const clearContinuousRestartTimer = useCallback(() => {
    if (continuousRestartTimerRef.current !== null) {
      window.clearTimeout(continuousRestartTimerRef.current);
      continuousRestartTimerRef.current = null;
    }
  }, []);

  const scheduleContinuousRestart = useCallback(
    (delayMs: number, fn: () => void) => {
      clearContinuousRestartTimer();
      continuousRestartTimerRef.current = window.setTimeout(() => {
        continuousRestartTimerRef.current = null;
        if (
          unmountedRef.current ||
          isStoppingRef.current ||
          !continuousModeRef.current ||
          flowStateRef.current === "thinking" ||
          flowStateRef.current === "speaking" ||
          document.visibilityState === "hidden"
        ) {
          return;
        }
        fn();
      }, delayMs);
    },
    [clearContinuousRestartTimer],
  );

  const stopBargeInListener = useCallback(() => {
    if (bargeStartTimerRef.current !== null) {
      window.clearTimeout(bargeStartTimerRef.current);
      bargeStartTimerRef.current = null;
    }
    if (bargeRestartTimerRef.current !== null) {
      window.clearTimeout(bargeRestartTimerRef.current);
      bargeRestartTimerRef.current = null;
    }
    if (bargeRecRef.current) {
      try {
        bargeRecRef.current.onend = null;
        bargeRecRef.current.onerror = null;
        bargeRecRef.current.onresult = null;
        bargeRecRef.current.abort?.();
        bargeRecRef.current.stop();
      } catch {
        // ignore
      }
      bargeRecRef.current = null;
    }
  }, []);

  // Pre-warm speech synthesis voices so female Indian voices are ready immediately
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const warm = () => {
      try {
        synth.getVoices();
      } catch {
        // ignore
      }
    };
    warm();
    synth.addEventListener?.("voiceschanged", warm);
    return () => {
      synth.removeEventListener?.("voiceschanged", warm);
    };
  }, []);

  const cleanupResources = useCallback(() => {
    clearContinuousRestartTimer();
    stopBargeInListener();
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (synthWaveTimerRef.current !== null) {
      window.clearInterval(synthWaveTimerRef.current);
      synthWaveTimerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setLevels(DEFAULT_IDLE_BARS);
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      continuousModeRef.current = false;
      if (handoffTimerRef.current !== null) {
        window.clearTimeout(handoffTimerRef.current);
        handoffTimerRef.current = null;
      }
      cleanupResources();
      clearContinuousRestartTimer();
    };
  }, [cleanupResources, clearContinuousRestartTimer]);

  const startSyntheticWaveform = useCallback((energy = 0.55) => {
    if (synthWaveTimerRef.current !== null) {
      window.clearInterval(synthWaveTimerRef.current);
    }
    synthWaveTimerRef.current = window.setInterval(() => {
      setLevels(
        Array.from({ length: 7 }, (_, i) => {
          const center = 1 - Math.abs(i - 3) * 0.16;
          return Math.max(0.18, Math.min(1, center * energy + Math.random() * 0.35));
        }),
      );
    }, 120);
  }, []);

  const stopListening = useCallback(() => {
    isStoppingRef.current = true;
    clearContinuousRestartTimer();
    cleanupResources();
    setInterimTranscript("");
    setFlowState((prev) => (prev === "listening" ? "idle" : prev));
  }, [cleanupResources, clearContinuousRestartTimer]);

  const startBrowserSpeechFallback = useCallback(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) {
      setMicError("Speech recognition is not supported in this browser.");
      continuousModeRef.current = false;
      setContinuousMode(false);
      setFlowState("idle");
      return;
    }

    cleanupResources();
    isStoppingRef.current = false;
    setMicError(null);
    setSttEngine("browser");
    setInterimTranscript("");
    setFlowState("listening");
    startSyntheticWaveform(0.32);

    const rec = new Ctor();
    rec.lang = voiceLangRef.current === "hinglish" ? "hi-IN" : "en-IN";
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 3;

    let finalTranscript = "";
    let delivered = false;
    let fatalError = false;
    let transientDelayMs = 200;

    const restartOrIdle = (delayMs: number) => {
      cleanupResources();
      setInterimTranscript("");
      if (
        !fatalError &&
        continuousModeRef.current &&
        !isStoppingRef.current &&
        !unmountedRef.current
      ) {
        setFlowState("listening");
        scheduleContinuousRestart(delayMs, () => {
          startBrowserSpeechFallback();
        });
      } else {
        setFlowState("idle");
      }
    };

    const deliver = (raw: string) => {
      if (delivered) return;
      const roman = normalizeVoiceTranscript(raw.trim()).trim();
      if (!roman) {
        if (!isStoppingRef.current) {
          restartOrIdle(250);
        }
        return;
      }
      delivered = true;
      retryBackoffMsRef.current = 200;
      cleanupResources();
      setInterimTranscript("");
      setFlowState("thinking");
      onTranscriptRef.current(roman);
    };

    const armSilenceTimer = () => {
      if (silenceTimerRef.current !== null) {
        window.clearTimeout(silenceTimerRef.current);
      }
      silenceTimerRef.current = window.setTimeout(() => {
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }, SILENCE_STOP_MS);
    };

    rec.onspeechstart = () => {
      retryBackoffMsRef.current = 200;
      startSyntheticWaveform(0.75);
    };

    rec.onresult = (ev) => {
      retryBackoffMsRef.current = 200;
      let interim = "";
      let finals = "";
      for (let i = 0; i < ev.results.length; i++) {
        const res = ev.results[i];
        const txt = pickBestSpeechAlternative(res);
        if (res?.isFinal) finals += `${txt} `;
        else interim += `${txt} `;
      }
      if (finals.trim()) finalTranscript = finals.trim();
      const combined = `${finalTranscript} ${interim.trim()}`.trim();
      if (combined) {
        setInterimTranscript(normalizeVoiceTranscript(combined));
        startSyntheticWaveform(0.8);
        armSilenceTimer();
      }
      if (finals.trim() && !interim.trim()) {
        deliver(finalTranscript);
      }
    };

    rec.onerror = (ev) => {
      const code = ev.error ?? "";
      if (code === "not-allowed" || code === "service-not-allowed") {
        fatalError = true;
        continuousModeRef.current = false;
        setContinuousMode(false);
        setMicError(
          "Microphone access blocked — allow mic permission in your browser and tap Voice again.",
        );
        cleanupResources();
        setInterimTranscript("");
        setFlowState("idle");
        return;
      }
      if (code === "network" || code === "audio-capture") {
        transientDelayMs = Math.min(1200, Math.round(retryBackoffMsRef.current * 1.5));
        retryBackoffMsRef.current = transientDelayMs;
      } else {
        // no-speech / aborted: keep always-listening loop snappy
        transientDelayMs = 200;
      }
    };

    rec.onend = () => {
      if (delivered || fatalError) return;
      const text = finalTranscript.trim();
      if (text) {
        deliver(text);
      } else {
        restartOrIdle(transientDelayMs);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      if (continuousModeRef.current && !isStoppingRef.current && !unmountedRef.current) {
        setFlowState("listening");
        scheduleContinuousRestart(400, () => {
          startBrowserSpeechFallback();
        });
      } else {
        cleanupResources();
        setFlowState("idle");
      }
    }
  }, [cleanupResources, scheduleContinuousRestart, startSyntheticWaveform]);

  const startServerSttRecording = useCallback(async (provider: "gnani-prisma-v3" | "groq") => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      startBrowserSpeechFallback();
      return;
    }

    cleanupResources();
    isStoppingRef.current = false;
    manualFinishRef.current = false;
    setMicError(null);
    setSttEngine(provider);
    setInterimTranscript("");
    setFlowState("listening");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (isStoppingRef.current || unmountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")
            ? "audio/ogg;codecs=opus"
            : MediaRecorder.isTypeSupported("audio/mp4")
              ? "audio/mp4"
              : undefined;
      const filename =
        mimeType?.includes("ogg")
          ? "voice.ogg"
          : mimeType?.includes("mp4")
            ? "voice.mp4"
            : "voice.webm";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      const startedAt = Date.now();
      let heardSpeech = false;
      let lastLoudAt = Date.now();
      let stoppedBySilenceTimeout = false;

      const continueOrIdle = (delayMs = 150) => {
        if (continuousModeRef.current && !isStoppingRef.current && !unmountedRef.current) {
          setFlowState("listening");
          scheduleContinuousRestart(delayMs, () => {
            void startServerSttRecording(provider);
          });
        } else {
          setFlowState("idle");
        }
      };

      recorder.onstop = async () => {
        const wasManualFinish = manualFinishRef.current;
        manualFinishRef.current = false;
        const blob = new Blob(chunksRef.current, { type: mimeType ?? "audio/webm" });
        cleanupResources();
        if (isStoppingRef.current || unmountedRef.current) {
          return;
        }
        if (
          (!wasManualFinish && (stoppedBySilenceTimeout || !heardSpeech)) ||
          blob.size < 400
        ) {
          continueOrIdle(150);
          return;
        }

        setFlowState("transcribing");
        try {
          const fd = new FormData();
          fd.append("audio_file", blob, filename);
          const res = await fetch("/api/voice/transcribe", {
            method: "POST",
            body: fd,
            signal: AbortSignal.timeout(15000),
          });
          const json = (await res.json()) as {
            ok?: boolean;
            transcript?: string;
            fallback?: string;
          };
          if (json.ok && json.transcript?.trim()) {
            const roman = normalizeVoiceTranscript(json.transcript.trim()).trim();
            if (roman) {
              setFlowState("thinking");
              onTranscriptRef.current(roman);
            } else {
              continueOrIdle(150);
            }
          } else if (json.ok) {
            // Empty transcript (silence / <0.1s clip) — stay on Gnani/server STT
            continueOrIdle(150);
          } else {
            preferBrowserRef.current = true;
            startBrowserSpeechFallback();
          }
        } catch {
          preferBrowserRef.current = true;
          startBrowserSpeechFallback();
        }
      };

      // Live audio-level waveform + 1.8s silence / 20s max auto-stop via Web Audio AnalyserNode
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const audioCtx = new AudioCtx();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const samples = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          if (!recorderRef.current || recorderRef.current.state !== "recording") return;
          analyser.getByteTimeDomainData(samples);
          let sumSq = 0;
          for (let i = 0; i < samples.length; i++) {
            const v = ((samples[i] ?? 128) - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / Math.max(1, samples.length));
          const now = Date.now();
          if (rms >= SILENCE_THRESHOLD_RMS) {
            heardSpeech = true;
            lastLoudAt = now;
          }

          const energy = Math.min(1, rms * 10);
          setLevels(
            Array.from({ length: 7 }, (_, i) => {
              const center = 1 - Math.abs(i - 3) * 0.14;
              return Math.max(0.16, Math.min(1, energy * center + (heardSpeech ? 0.12 : 0.04)));
            }),
          );

          const silentFor = now - lastLoudAt;
          const elapsed = now - startedAt;
          if (
            (heardSpeech && silentFor >= SILENCE_STOP_MS) ||
            elapsed >= MAX_RECORDING_MS ||
            (!heardSpeech && elapsed >= NO_SPEECH_TIMEOUT_MS)
          ) {
            if (!heardSpeech && elapsed < MAX_RECORDING_MS) {
              stoppedBySilenceTimeout = true;
            }
            try {
              recorderRef.current.stop();
            } catch {
              // ignore
            }
            return;
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      } else {
        startSyntheticWaveform(0.5);
        silenceTimerRef.current = window.setTimeout(() => {
          try {
            recorderRef.current?.stop();
          } catch {
            // ignore
          }
        }, MAX_RECORDING_MS);
      }

      recorderRef.current = recorder;
      recorder.start();
    } catch (err) {
      const errName =
        err && typeof err === "object" && "name" in err && typeof err.name === "string"
          ? err.name
          : "";
      if (errName === "NotAllowedError" || errName === "PermissionDeniedError") {
        continuousModeRef.current = false;
        setContinuousMode(false);
        setMicError(
          "Microphone access blocked — allow mic permission in your browser and tap Voice again.",
        );
        cleanupResources();
        setFlowState("idle");
        return;
      }
      startBrowserSpeechFallback();
    }
  }, [
    cleanupResources,
    scheduleContinuousRestart,
    startBrowserSpeechFallback,
    startSyntheticWaveform,
  ]);

  const finishRecordingNow = useCallback(() => {
    manualFinishRef.current = true;
    if (recorderRef.current && recorderRef.current.state === "recording") {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
      return;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }
  }, []);

  const startListening = useCallback(() => {
    stopWakeListener();
    stopBargeInListener();
    clearContinuousRestartTimer();
    onBargeInRef.current();
    isStoppingRef.current = false;
    setMicError(null);

    const launch = async () => {
      if (preferBrowserRef.current) {
        startBrowserSpeechFallback();
        return;
      }
      if (serverSttProviderRef.current === null) {
        try {
          const res = await fetch("/api/voice/transcribe", {
            signal: AbortSignal.timeout(3000),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              provider?: string;
              gnani_configured?: boolean;
              groq_configured?: boolean;
            };
            if (json.gnani_configured || json.provider === "gnani-prisma-v3") {
              serverSttProviderRef.current = "gnani-prisma-v3";
            } else if (json.groq_configured) {
              serverSttProviderRef.current = "groq";
            } else {
              serverSttProviderRef.current = "browser";
            }
          } else {
            serverSttProviderRef.current = "browser";
          }
        } catch {
          serverSttProviderRef.current = "browser";
        }
      }
      if (isStoppingRef.current || unmountedRef.current) return;
      const activeServerStt = serverSttProviderRef.current;
      if (
        (activeServerStt === "gnani-prisma-v3" || activeServerStt === "groq") &&
        !preferBrowserRef.current
      ) {
        await startServerSttRecording(activeServerStt);
      } else {
        startBrowserSpeechFallback();
      }
    };

    void launch();
  }, [
    clearContinuousRestartTimer,
    startBrowserSpeechFallback,
    startServerSttRecording,
    stopBargeInListener,
    stopWakeListener,
  ]);

  const endVoiceMode = useCallback(() => {
    continuousModeRef.current = false;
    setContinuousMode(false);
    isStoppingRef.current = true;
    setMicError(null);
    clearContinuousRestartTimer();
    if (handoffTimerRef.current !== null) {
      window.clearTimeout(handoffTimerRef.current);
      handoffTimerRef.current = null;
    }
    stopBargeInListener();
    onBargeInRef.current();
    cleanupResources();
    setInterimTranscript("");
    setFlowState("idle");
  }, [cleanupResources, clearContinuousRestartTimer, stopBargeInListener]);

  const toggleContinuousMode = useCallback(() => {
    if (continuousModeRef.current || flowState === "listening") {
      endVoiceMode();
      return;
    }
    continuousModeRef.current = true;
    setContinuousMode(true);
    setMicError(null);
    startListening();
  }, [endVoiceMode, flowState, startListening]);

  const toggleVoiceLang = useCallback(() => {
    setVoiceLang((prev) => {
      const next: VoiceLanguageMode = prev === "hinglish" ? "en" : "hinglish";
      voiceLangRef.current = next;
      return next;
    });
    if (
      flowStateRef.current === "listening" &&
      !isStoppingRef.current &&
      !unmountedRef.current
    ) {
      window.setTimeout(() => {
        if (
          continuousModeRef.current &&
          !isStoppingRef.current &&
          !unmountedRef.current &&
          flowStateRef.current === "listening"
        ) {
          startListening();
        }
      }, 60);
    }
  }, [startListening]);

  // Always-listening watchdog: if Voice On is active and state ever drops to idle
  // (e.g. after a transient error, empty turn, or tab switch), automatically resume listening.
  useEffect(() => {
    if (!continuousMode) return;
    const resumeIfIdle = () => {
      if (
        unmountedRef.current ||
        isStoppingRef.current ||
        !continuousModeRef.current ||
        flowStateRef.current !== "idle" ||
        document.visibilityState === "hidden" ||
        micError
      ) {
        return;
      }
      startListening();
    };

    const timer =
      flowState === "idle" && !micError
        ? window.setTimeout(resumeIfIdle, 350)
        : null;

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        resumeIfIdle();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [continuousMode, flowState, micError, startListening]);

  const toggleWakeWord = useCallback(() => {
    setWakeWordEnabled((prev) => {
      const next = !prev;
      wakeWordEnabledRef.current = next;
      if (!next) {
        stopWakeListener();
      }
      return next;
    });
  }, [stopWakeListener]);

  // Always-on passive background "Hey Twiggy" wake-word listener (no button needed)
  useEffect(() => {
    if (!wakeWordEnabled || continuousMode || flowState !== "idle") {
      stopWakeListener();
      return;
    }
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) return;

    let cancelled = false;
    let awaitingGesture = false;

    const detachGestureRetry = () => {
      awaitingGesture = false;
      window.removeEventListener("pointerdown", retryOnGesture);
      window.removeEventListener("keydown", retryOnGesture);
    };

    const retryOnGesture = () => {
      detachGestureRetry();
      if (
        !cancelled &&
        wakeWordEnabledRef.current &&
        !continuousModeRef.current &&
        flowStateRef.current === "idle" &&
        !wakeRecRef.current
      ) {
        startPassive();
      }
    };

    const armGestureRetry = () => {
      if (awaitingGesture || cancelled) return;
      awaitingGesture = true;
      window.addEventListener("pointerdown", retryOnGesture, { once: true });
      window.addEventListener("keydown", retryOnGesture, { once: true });
    };

    const startPassive = () => {
      if (
        cancelled ||
        !wakeWordEnabledRef.current ||
        continuousModeRef.current ||
        flowStateRef.current !== "idle" ||
        document.visibilityState === "hidden" ||
        wakeRecRef.current
      ) {
        return;
      }

      const rec = new Ctor();
      rec.lang = voiceLangRef.current === "hinglish" ? "hi-IN" : "en-IN";
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 3;

      let triggered = false;
      rec.onresult = (ev) => {
        if (triggered || cancelled) return;
        const startIdx = ev.resultIndex ?? 0;
        let check: { matched: boolean; remainder: string } = { matched: false, remainder: "" };
        for (let i = startIdx; i < ev.results.length && !check.matched; i++) {
          const res = ev.results[i];
          if (!res) continue;
          for (let a = 0; a < res.length; a++) {
            const altText = res[a]?.transcript ?? "";
            const candidate = detectWakeWord(altText);
            if (candidate.matched) {
              check = candidate;
              break;
            }
          }
        }
        if (!check.matched) return;

        triggered = true;
        detachGestureRetry();
        stopWakeListener();
        playWakeChime();
        continuousModeRef.current = true;
        setContinuousMode(true);

        if (check.remainder.length >= 3) {
          setFlowState("thinking");
          onTranscriptRef.current(check.remainder);
        } else {
          // Schedule handoff on unmountedRef so flowState -> "listening" cleanup does NOT cancel it!
          if (handoffTimerRef.current !== null) {
            window.clearTimeout(handoffTimerRef.current);
          }
          setFlowState("listening");
          handoffTimerRef.current = window.setTimeout(() => {
            handoffTimerRef.current = null;
            if (!unmountedRef.current && continuousModeRef.current) {
              startListening();
            }
          }, 180);
        }
      };

      rec.onerror = (ev) => {
        if (
          ev.error === "not-allowed" ||
          ev.error === "service-not-allowed" ||
          ev.error === "aborted" ||
          ev.error === "audio-capture"
        ) {
          // Keep wake word enabled; silently retry on next user gesture
          armGestureRetry();
        }
      };

      rec.onend = () => {
        wakeRecRef.current = null;
        setWakeWordListening(false);
        if (
          !cancelled &&
          !triggered &&
          !awaitingGesture &&
          wakeWordEnabledRef.current &&
          !continuousModeRef.current &&
          flowStateRef.current === "idle"
        ) {
          wakeRestartTimerRef.current = window.setTimeout(startPassive, 450);
        }
      };

      wakeRecRef.current = rec;
      try {
        rec.start();
        setWakeWordListening(true);
      } catch {
        wakeRecRef.current = null;
        setWakeWordListening(false);
        armGestureRetry();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible" && !wakeRecRef.current && !awaitingGesture) {
        startPassive();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    startPassive();
    return () => {
      cancelled = true;
      detachGestureRetry();
      document.removeEventListener("visibilitychange", onVisibility);
      stopWakeListener();
    };
  }, [wakeWordEnabled, continuousMode, flowState, voiceLang, startListening, stopWakeListener]);

  // Active verbal barge-in watcher while Genie is speaking ("Suno", "Listen", "सुनो", "Hey Twiggy")
  useEffect(() => {
    if (flowState !== "speaking") {
      stopBargeInListener();
      return;
    }
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) return;

    let cancelled = false;
    let triggered = false;

    const startWatcher = () => {
      if (cancelled || triggered || flowStateRef.current !== "speaking") return;

      const rec = new Ctor();
      rec.lang = voiceLangRef.current === "hinglish" ? "hi-IN" : "en-IN";
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 3;

      rec.onresult = (ev) => {
        if (triggered || cancelled) return;
        const startIdx = ev.resultIndex ?? 0;
        let check: { matched: boolean; remainder: string } = { matched: false, remainder: "" };
        for (let i = startIdx; i < ev.results.length && !check.matched; i++) {
          const res = ev.results[i];
          if (!res) continue;
          for (let a = 0; a < res.length; a++) {
            const altText = res[a]?.transcript ?? "";
            const candidate = detectBargeIn(altText);
            if (candidate.matched) {
              check = candidate;
              break;
            }
          }
        }
        if (!check.matched) return;

        triggered = true;
        stopBargeInListener();
        onBargeInRef.current();
        playWakeChime();
        continuousModeRef.current = true;
        setContinuousMode(true);

        if (check.remainder.length >= 3) {
          setFlowState("thinking");
          onTranscriptRef.current(check.remainder);
        } else {
          // Schedule handoff on unmountedRef so flowState -> "listening" cleanup does NOT cancel it!
          if (handoffTimerRef.current !== null) {
            window.clearTimeout(handoffTimerRef.current);
          }
          setFlowState("listening");
          handoffTimerRef.current = window.setTimeout(() => {
            handoffTimerRef.current = null;
            if (!unmountedRef.current && continuousModeRef.current) {
              startListening();
            }
          }, 180);
        }
      };

      rec.onerror = () => {
        // Ignore transient recognition errors while TTS plays
      };

      rec.onend = () => {
        bargeRecRef.current = null;
        if (!cancelled && !triggered && flowStateRef.current === "speaking") {
          bargeRestartTimerRef.current = window.setTimeout(startWatcher, 250);
        }
      };

      bargeRecRef.current = rec;
      try {
        rec.start();
      } catch {
        // ignore if mic already busy
      }
    };

    // Short 120ms grace period so speakers settle when TTS starts
    bargeStartTimerRef.current = window.setTimeout(startWatcher, 120);

    return () => {
      cancelled = true;
      stopBargeInListener();
    };
  }, [flowState, voiceLang, startListening, stopBargeInListener]);

  return {
    continuousMode,
    flowState,
    levels,
    interimTranscript,
    sttEngine,
    voiceLang,
    wakeWordEnabled,
    wakeWordListening,
    micError,
    toggleWakeWord,
    toggleVoiceLang,
    setFlowState,
    toggleContinuousMode,
    startListening,
    stopListening,
    finishRecordingNow,
    endVoiceMode,
  };
}

export function VoiceControls({
  voiceEnabled,
  onToggleVoice,
  continuousMode,
  flowState,
  onToggleContinuous,
  variant = "default",
}: {
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  continuousMode: boolean;
  flowState: VoiceFlowState;
  onToggleContinuous: () => void;
  variant?: "default" | "inline";
}) {
  const isListening = flowState === "listening";
  const isTranscribing = flowState === "transcribing";

  if (variant === "inline") {
    return (
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onToggleContinuous}
          disabled={isTranscribing}
          title={
            continuousMode
              ? "Stop hands-free Voice Mode"
              : "Start hands-free Hinglish Voice Mode"
          }
          className={`flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-xs font-bold transition cursor-pointer ${
            continuousMode || isListening
              ? "bg-[color:var(--red)] text-white shadow-[0_4px_12px_rgba(227,28,28,0.28)]"
              : "text-[color:var(--brown)] hover:bg-[color:var(--cream)]"
          } ${isListening ? "animate-pulse" : ""} disabled:opacity-50`}
        >
          {continuousMode || isListening ? (
            <MicOff className="h-3.5 w-3.5" />
          ) : (
            <Mic className="h-3.5 w-3.5" />
          )}
          <span>
            {isListening
              ? "Listening"
              : isTranscribing
                ? "..."
                : continuousMode
                  ? "Voice On"
                  : "Voice"}
          </span>
        </button>

        <span
          className="mx-0.5 h-4 w-px bg-[rgba(61,36,21,0.16)]"
          aria-hidden="true"
        />

        <button
          type="button"
          onClick={onToggleVoice}
          title={voiceEnabled ? "Spoken replies on" : "Spoken replies muted"}
          aria-label={voiceEnabled ? "Mute spoken replies" : "Unmute spoken replies"}
          className={`flex h-8 w-8 items-center justify-center rounded-full transition cursor-pointer ${
            voiceEnabled
              ? "bg-[color:var(--red)]/12 text-[color:var(--red)] hover:bg-[color:var(--red)]/20"
              : "text-[rgba(61,36,21,0.58)] hover:bg-[color:var(--cream)] hover:text-[color:var(--brown)]"
          }`}
        >
          {voiceEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={onToggleVoice}
        title={voiceEnabled ? "Spoken replies on" : "Spoken replies muted"}
        aria-label={voiceEnabled ? "Mute spoken replies" : "Unmute spoken replies"}
        className={`flex h-9 w-9 items-center justify-center rounded-full border transition cursor-pointer ${
          voiceEnabled
            ? "border-[color:var(--red)] bg-[color:var(--red)] text-white"
            : "border-[rgba(61,36,21,0.24)] bg-[#fffaf1] text-[color:var(--brown)] hover:border-[color:var(--red)]"
        }`}
      >
        {voiceEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={onToggleContinuous}
        disabled={isTranscribing}
        title={
          continuousMode
            ? "Stop hands-free Voice Mode"
            : "Start hands-free Hinglish Voice Mode"
        }
        className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition cursor-pointer ${
          continuousMode || isListening
            ? "border-[color:var(--red)] bg-[color:var(--red)] text-white shadow-[0_6px_16px_rgba(227,28,28,0.28)]"
            : "border-[rgba(61,36,21,0.24)] bg-[#fffaf1] text-[color:var(--brown)] hover:border-[color:var(--red)]"
        } ${isListening ? "animate-pulse" : ""} disabled:opacity-50`}
      >
        {continuousMode || isListening ? (
          <MicOff className="h-4 w-4" />
        ) : (
          <Mic className="h-4 w-4" />
        )}
        {isListening
          ? "Listening"
          : isTranscribing
            ? "..."
            : continuousMode
              ? "Voice On"
              : "Voice"}
      </button>
    </div>
  );
}

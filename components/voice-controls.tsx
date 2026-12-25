"use client";

import { useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX } from "lucide-react";
import { formatForSpeech } from "@/src/domain/speech";

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function stopActiveSpeech(audioRef: { current: HTMLAudioElement | null }) {
  if (audioRef.current) {
    audioRef.current.pause();
    audioRef.current.currentTime = 0;
    audioRef.current = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakTextWithFallback(
  markdown: string,
  audioRef: { current: HTMLAudioElement | null },
): Promise<void> {
  stopActiveSpeech(audioRef);
  const spoken = formatForSpeech(markdown);
  if (!spoken) return;

  try {
    const res = await fetch("/api/voice/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: markdown, language: "en-IN" }),
    });
    const contentType = res.headers.get("content-type") ?? "";
    if (res.ok && contentType.startsWith("audio/")) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        if (audioRef.current === audio) audioRef.current = null;
      };
      await audio.play();
      return;
    }
  } catch {
    // fall through to browser speech synthesis
  }

  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    const utter = new SpeechSynthesisUtterance(spoken);
    utter.lang = "en-IN";
    utter.rate = 1.02;
    window.speechSynthesis.speak(utter);
  }
}

export function VoiceControls({
  voiceEnabled,
  onToggleVoice,
  onTranscript,
  onBargeIn,
}: {
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  onTranscript: (text: string) => void;
  onBargeIn: () => void;
}) {
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const startBrowserSpeechFallback = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Ctor) {
      setRecording(false);
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const first = ev.results?.[0]?.[0]?.transcript;
      if (first) onTranscript(first);
    };
    rec.onerror = () => setRecording(false);
    rec.onend = () => setRecording(false);
    recognitionRef.current = rec;
    setRecording(true);
    rec.start();
  };

  const handleMicToggle = async () => {
    // Instant barge-in: stop active TTS whenever mic is pressed
    onBargeIn();

    if (recording) {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.stop();
      }
      if (recognitionRef.current) {
        recognitionRef.current.stop();
        recognitionRef.current = null;
      }
      setRecording(false);
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      startBrowserSpeechFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        if (blob.size === 0) return;

        setProcessing(true);
        try {
          const fd = new FormData();
          fd.append("audio", blob, "voice.webm");
          const res = await fetch("/api/voice/stt", { method: "POST", body: fd });
          const json = (await res.json()) as {
            ok: boolean;
            transcript?: string;
            fallback?: string;
          };
          if (json.ok && json.transcript?.trim()) {
            onTranscript(json.transcript.trim());
          } else {
            startBrowserSpeechFallback();
          }
        } catch {
          startBrowserSpeechFallback();
        } finally {
          setProcessing(false);
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      startBrowserSpeechFallback();
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        onClick={onToggleVoice}
        title={voiceEnabled ? "Voice replies on" : "Voice replies off"}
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
        onClick={handleMicToggle}
        disabled={processing}
        title={recording ? "Stop listening" : "Push to talk"}
        className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition cursor-pointer ${
          recording
            ? "border-[color:var(--red)] bg-[color:var(--red)] text-white animate-pulse"
            : "border-[rgba(61,36,21,0.24)] bg-[#fffaf1] text-[color:var(--brown)] hover:border-[color:var(--red)]"
        } disabled:opacity-50`}
      >
        {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        {recording ? "Listening" : processing ? "..." : "Voice"}
      </button>
    </div>
  );
}

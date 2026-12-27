"use client";

import { Mic, Square, Volume2, X } from "lucide-react";
import type { VoiceLanguageMode } from "@/src/domain/speech";
import type { SttEngine, VoiceFlowState } from "./voice-controls";

export function VoiceFlowBar({
  state,
  levels,
  interimTranscript,
  sttEngine,
  voiceLang,
  onToggleLang,
  continuousMode,
  muted,
  micError,
  onResumeListening,
  onFinishRecording,
  onInterrupt,
  onEndVoice,
}: {
  state: VoiceFlowState;
  levels: number[];
  interimTranscript: string;
  sttEngine: SttEngine;
  voiceLang: VoiceLanguageMode;
  onToggleLang: () => void;
  continuousMode: boolean;
  muted: boolean;
  micError?: string | null;
  onResumeListening?: () => void;
  onFinishRecording?: () => void;
  onInterrupt: () => void;
  onEndVoice: () => void;
}) {
  if (!continuousMode && state === "idle" && !micError) return null;

  const bars = levels.length === 7 ? levels : [0.22, 0.45, 0.72, 0.9, 0.65, 0.38, 0.25];
  const isHinglish = voiceLang === "hinglish";

  const statusLabel =
    state === "listening"
      ? continuousMode
        ? "Always Listening..."
        : "Listening..."
      : state === "transcribing"
        ? "Transcribing..."
        : state === "thinking"
          ? "Genie is thinking..."
          : state === "speaking"
            ? "Speaking..."
            : micError
              ? "Microphone paused"
              : "Re-arming mic...";

  const engineLabel =
    sttEngine === "gnani-prisma-v3"
      ? "Gnani Prisma v3"
      : sttEngine === "groq"
        ? isHinglish
          ? "Groq Hinglish"
          : "Groq Whisper"
        : isHinglish
          ? "Hindi + En"
          : "English IN";

  return (
    <div
      role="status"
      aria-live="polite"
      className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[16px] border border-[color:var(--red)]/25 bg-[#fffaf1] px-3.5 py-2 text-xs text-[color:var(--brown)] shadow-[0_4px_14px_rgba(80,40,10,0.06)]"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {state === "listening" ? (
          <div
            className="flex h-6 items-center gap-[3px] rounded-full bg-[color:var(--red)]/10 px-2.5"
            aria-hidden="true"
          >
            {bars.map((lv, idx) => (
              <span
                key={idx}
                className="w-[3px] rounded-full bg-[color:var(--red)] transition-[height] duration-100"
                style={{
                  height: `${Math.max(4, Math.min(18, Math.round(lv * 18)))}px`,
                }}
              />
            ))}
          </div>
        ) : state === "speaking" ? (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[color:var(--teal)] text-white animate-pulse">
            <Volume2 className="h-3.5 w-3.5" />
          </span>
        ) : state === "transcribing" || state === "thinking" ? (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[color:var(--orange)] text-white">
            <span className="h-2 w-2 rounded-full bg-white animate-ping" />
          </span>
        ) : (
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[color:var(--brown)]/12 text-[color:var(--brown)]">
            <Mic className="h-3.5 w-3.5" />
          </span>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-bold text-[color:var(--brown)]">{statusLabel}</span>
            <span className="rounded-full border border-[rgba(61,36,21,0.14)] bg-[color:var(--cream)] px-2 py-0.5 text-[10px] font-bold text-[color:var(--rust)]">
              {engineLabel}
            </span>
            {continuousMode && (
              <span className="rounded-full bg-[color:var(--teal)]/15 px-2 py-0.5 text-[10px] font-bold text-[#165e56]">
                Hands-Free
              </span>
            )}
            {muted && continuousMode && (
              <span className="text-[10px] font-medium text-[rgba(61,36,21,0.58)]">
                (Muted)
              </span>
            )}
          </div>
          {state === "listening" && (
            <p className="truncate text-[11px] italic text-[rgba(61,36,21,0.68)]">
              {interimTranscript
                ? `“${interimTranscript}”`
                : isHinglish
                  ? "Boliye Hindi ya English mein... (e.g. 'dusra wala add karo')"
                  : "Speak in English... (e.g. 'add number 2')"}
            </p>
          )}
          {state === "listening" && onFinishRecording && (
          <button
            type="button"
            onClick={onFinishRecording}
            className="inline-flex items-center gap-1 rounded-full bg-[color:var(--brown)] px-2.5 py-1 text-[11px] font-bold text-[#fffaf1] hover:bg-[color:var(--rust)] transition cursor-pointer"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Stop &amp; Send
          </button>
        )}

        {state === "speaking" && (
            <p className="truncate text-[11px] italic text-[rgba(61,36,21,0.62)]">
              {isHinglish
                ? "Boliye \"Suno\" ya \"Listen\" interrupt karke bolne ke liye"
                : "Say \"Suno\" or \"Listen\" to interrupt and speak"}
            </p>
          )}
          {state === "idle" && micError && (
            <p className="truncate text-[11px] font-medium text-[color:var(--red-deep)]">
              {micError}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {state === "idle" && onResumeListening && (
          <button
            type="button"
            onClick={onResumeListening}
            className="inline-flex items-center gap-1 rounded-full bg-[color:var(--red)] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[color:var(--red-deep)] transition cursor-pointer"
          >
            <Mic className="h-3 w-3" />
            {micError ? "Retry Mic" : "Resume"}
          </button>
        )}

        <button
          type="button"
          onClick={onToggleLang}
          title={
            isHinglish
              ? "Switch voice language to English only"
              : "Switch voice language to Hindi + English (Hinglish)"
          }
          className={`rounded-full border px-2.5 py-1 text-[10.5px] font-extrabold transition cursor-pointer ${
            isHinglish
              ? "border-[color:var(--orange)]/45 bg-[color:var(--orange)]/15 text-[color:var(--rust)] hover:bg-[color:var(--orange)]/25"
              : "border-[rgba(61,36,21,0.22)] bg-[color:var(--cream)] text-[color:var(--brown)] hover:border-[color:var(--red)]"
          }`}
        >
          {isHinglish ? "हिं + En" : "English"}
        </button>

        {state === "listening" && onFinishRecording && (
          <button
            type="button"
            onClick={onFinishRecording}
            className="inline-flex items-center gap-1 rounded-full bg-[color:var(--brown)] px-2.5 py-1 text-[11px] font-bold text-[#fffaf1] hover:bg-[color:var(--rust)] transition cursor-pointer"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Stop &amp; Send
          </button>
        )}

        {state === "speaking" && (
          <button
            type="button"
            onClick={onInterrupt}
            className="inline-flex items-center gap-1 rounded-full bg-[color:var(--red)] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[color:var(--red-deep)] transition cursor-pointer"
          >
            <Square className="h-2.5 w-2.5 fill-current" />
            Interrupt / Stop
          </button>
        )}

        <button
          type="button"
          onClick={onEndVoice}
          className="inline-flex items-center gap-1 rounded-full border border-[rgba(61,36,21,0.22)] bg-[color:var(--cream)] px-2.5 py-1 text-[11px] font-bold text-[color:var(--brown)] hover:border-[color:var(--red)] hover:text-[color:var(--red)] transition cursor-pointer"
        >
          <X className="h-3 w-3" />
          End Voice
        </button>
      </div>
    </div>
  );
}

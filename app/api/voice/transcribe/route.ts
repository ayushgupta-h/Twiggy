import { NextResponse } from "next/server";
import { normalizeVoiceTranscript } from "@/src/domain/transliterate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GNANI_STT_URL = "https://api.vachana.ai/stt/v3";
export const GNANI_STT_MODEL = "prisma-v3.0";
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024; // 10 MB (~30s+ audio)

export const HINGLISH_WHISPER_PROMPT =
  "Hey Twiggy! Suno, listen! Twiggy Genie food order in Romanized Hinglish (English letters only): Achha abhi na main Bengaluru mein hoon, mera location change karo, mujhe paneer biryani khani hai, budget 500 rupees, bina pyaaz lehsun, chatpata, pehla wala, dusra add karo, pehla aur dusra dono add karo, order kar do, checkout, haan confirm karo, band karo.";

function resolveAudioFilename(mimeType: string): string {
  const base = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base.includes("wav")) return "voice.wav";
  if (base.includes("ogg")) return "voice.ogg";
  if (base.includes("mp4") || base.includes("m4a")) return "voice.mp4";
  return "voice.webm";
}

function getActiveServerSttProvider(): "gnani-prisma-v3" | "groq" | "browser" {
  if (process.env.GNANI_API_KEY?.trim()) return "gnani-prisma-v3";
  if (process.env.GROQ_API_KEY?.trim()) return "groq";
  return "browser";
}

export async function GET() {
  const gnaniConfigured = Boolean(process.env.GNANI_API_KEY?.trim());
  const groqConfigured = Boolean(process.env.GROQ_API_KEY?.trim());
  const provider = gnaniConfigured
    ? "gnani-prisma-v3"
    : groqConfigured
      ? "groq:whisper-large-v3-turbo"
      : "browser";

  return NextResponse.json({
    ok: true,
    provider,
    gnani_configured: gnaniConfigured,
    groq_configured: groqConfigured,
    server_stt_configured: gnaniConfigured || groqConfigured,
    fallback: "browser",
  });
}

export async function POST(req: Request) {
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        fallback: "browser",
        message: "Expected multipart/form-data with audio_file.",
      },
      { status: 400 },
    );
  }

  const audio = formData.get("audio_file") ?? formData.get("audio");
  if (!(audio instanceof Blob)) {
    return NextResponse.json(
      {
        ok: false,
        fallback: "browser",
        message: "No audio_file blob provided.",
      },
      { status: 400 },
    );
  }

  if (audio.size > MAX_AUDIO_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        fallback: "browser",
        message: "Audio file exceeds maximum allowed size.",
      },
      { status: 413 },
    );
  }

  const activeProvider = getActiveServerSttProvider();

  // Clips < 0.1s or silent/empty payloads return HTTP 200 with empty transcript rather than 500
  if (audio.size < 100) {
    return NextResponse.json({
      ok: true,
      transcript: "",
      detected_language_code: null,
      provider: activeProvider,
    });
  }

  const filename = resolveAudioFilename(audio.type || "audio/webm");

  // Primary: Gnani.ai Prisma v3.0 REST API
  const gnaniKey = process.env.GNANI_API_KEY?.trim();
  if (gnaniKey) {
    try {
      const upstream = new FormData();
      upstream.append("audio_file", audio, filename);
      upstream.append("model", GNANI_STT_MODEL);
      upstream.append(
        "language_code",
        process.env.GNANI_LANGUAGE_CODE?.trim() || "hi-IN,en-IN",
      );
      upstream.append(
        "format",
        process.env.GNANI_STT_FORMAT?.trim() || "codemix",
      );

      const res = await fetch(GNANI_STT_URL, {
        method: "POST",
        headers: { "X-API-Key-ID": gnaniKey },
        body: upstream,
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        return NextResponse.json({
          ok: false,
          fallback: "browser",
          message: `Gnani STT HTTP ${res.status}; falling back to browser Web Speech API.`,
        });
      }

      const payload = (await res.json()) as {
        transcript?: string;
        detected_language_code?: string | null;
      };
      const rawTranscript = (payload.transcript ?? "").trim();
      const detectedLang = payload.detected_language_code ?? null;

      if (!rawTranscript) {
        return NextResponse.json({
          ok: true,
          transcript: "",
          detected_language_code: detectedLang,
          provider: "gnani-prisma-v3",
        });
      }

      const transcript = normalizeVoiceTranscript(rawTranscript);
      return NextResponse.json({
        ok: true,
        transcript,
        detected_language_code: detectedLang,
        provider: "gnani-prisma-v3",
      });
    } catch (err) {
      return NextResponse.json({
        ok: false,
        fallback: "browser",
        message:
          err instanceof Error
            ? `${err.message}; falling back to browser Web Speech API.`
            : "Gnani transcription failed; falling back to browser Web Speech API.",
      });
    }
  }

  // Secondary: Groq Whisper (if GNANI_API_KEY is unset and GROQ_API_KEY is set)
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey) {
    try {
      const upstream = new FormData();
      upstream.append("file", audio, filename);
      upstream.append("model", "whisper-large-v3-turbo");
      upstream.append("prompt", HINGLISH_WHISPER_PROMPT);
      upstream.append("response_format", "json");
      upstream.append("temperature", "0");

      const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${groqKey}` },
        body: upstream,
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        return NextResponse.json({
          ok: false,
          fallback: "browser",
          message: `Groq Whisper HTTP ${res.status}; falling back to browser Web Speech API.`,
        });
      }

      const payload = (await res.json()) as { text?: string };
      const rawText = (payload.text ?? "").trim();
      if (!rawText) {
        return NextResponse.json({
          ok: true,
          transcript: "",
          detected_language_code: null,
          provider: "groq:whisper-large-v3-turbo",
        });
      }

      return NextResponse.json({
        ok: true,
        transcript: normalizeVoiceTranscript(rawText),
        detected_language_code: null,
        provider: "groq:whisper-large-v3-turbo",
      });
    } catch (err) {
      return NextResponse.json({
        ok: false,
        fallback: "browser",
        message:
          err instanceof Error
            ? `${err.message}; falling back to browser Web Speech API.`
            : "Groq transcription failed; falling back to browser Web Speech API.",
      });
    }
  }

  return NextResponse.json({
    ok: false,
    fallback: "browser",
    message: "GNANI_API_KEY not configured; using browser Web Speech API.",
  });
}

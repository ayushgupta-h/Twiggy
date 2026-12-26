import { NextResponse } from "next/server";
import { normalizeVoiceTranscript } from "@/src/domain/transliterate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const HINGLISH_WHISPER_PROMPT =
  "Hey Twiggy! Suno, listen! Twiggy Genie food order in Romanized Hinglish (English letters only): Achha abhi na main Bengaluru mein hoon, mera location change karo, mujhe paneer biryani khani hai, budget 500 rupees, bina pyaaz lehsun, chatpata, pehla wala, dusra add karo, pehla aur dusra dono add karo, order kar do, checkout, haan confirm karo, band karo.";

export async function GET() {
  const groqConfigured = Boolean(process.env.GROQ_API_KEY?.trim());
  return NextResponse.json({
    ok: true,
    provider: "groq:whisper-large-v3-turbo",
    groq_configured: groqConfigured,
    fallback: "browser",
  });
}

export async function POST(req: Request) {
  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json(
      { ok: false, fallback: "browser", message: "Expected multipart/form-data with audio file." },
      { status: 400 },
    );
  }

  const audio = formData.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) {
    return NextResponse.json(
      { ok: false, fallback: "browser", message: "No audio blob provided." },
      { status: 400 },
    );
  }

  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (!groqKey) {
    return NextResponse.json({
      ok: false,
      fallback: "browser",
      message: "GROQ_API_KEY not configured; using browser SpeechRecognition (en-IN).",
    });
  }

  try {
    const upstream = new FormData();
    upstream.append("file", audio, "voice.webm");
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
        message: `Groq Whisper HTTP ${res.status}; falling back to browser SpeechRecognition (en-IN).`,
      });
    }

    const payload = (await res.json()) as { text?: string };
    const transcript = normalizeVoiceTranscript(payload.text?.trim() ?? "");
    if (!transcript) {
      return NextResponse.json({
        ok: false,
        fallback: "browser",
        message: "Empty transcription returned; falling back to browser SpeechRecognition (en-IN).",
      });
    }

    return NextResponse.json({
      ok: true,
      transcript,
      provider: "groq:whisper-large-v3-turbo",
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      fallback: "browser",
      message:
        err instanceof Error
          ? `${err.message}; falling back to browser SpeechRecognition (en-IN).`
          : "Groq transcription failed; falling back to browser SpeechRecognition (en-IN).",
    });
  }
}

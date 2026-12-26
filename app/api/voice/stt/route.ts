import { NextResponse } from "next/server";
import { normalizeVoiceTranscript } from "@/src/domain/transliterate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const provider = (process.env.STT_PROVIDER ?? "groq").trim().toLowerCase();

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

  try {
    if (provider === "sarvam") {
      const apiKey = process.env.SARVAM_API_KEY?.trim();
      if (!apiKey) {
        return NextResponse.json({
          ok: false,
          fallback: "browser",
          message: "SARVAM_API_KEY is not configured; using browser speech recognition fallback.",
        });
      }
      const upstream = new FormData();
      upstream.append("file", audio, "speech.webm");
      upstream.append("model", "saaras:v4");
      upstream.append("language_code", "unknown");

      const res = await fetch("https://api.sarvam.ai/speech-to-text", {
        method: "POST",
        headers: { "api-subscription-key": apiKey },
        body: upstream,
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        return NextResponse.json({
          ok: false,
          fallback: "browser",
          message: `Sarvam STT HTTP ${res.status}; falling back to browser speech recognition.`,
        });
      }
      const payload = (await res.json()) as { transcript?: string };
      return NextResponse.json({
        ok: true,
        transcript: normalizeVoiceTranscript(payload.transcript ?? ""),
        provider: "sarvam:saaras:v4",
      });
    }

    // Default: Groq whisper-large-v3-turbo
    const groqKey = process.env.GROQ_API_KEY?.trim();
    if (!groqKey) {
      return NextResponse.json({
        ok: false,
        fallback: "browser",
        message: "GROQ_API_KEY is not configured; using browser speech recognition fallback.",
      });
    }

    const upstream = new FormData();
    upstream.append("file", audio, "speech.webm");
    upstream.append("model", "whisper-large-v3-turbo");
    upstream.append(
      "prompt",
      "Hey Twiggy! Suno, listen! Twiggy Genie food order in Romanized Hinglish (English letters only): Achha abhi na main Bengaluru mein hoon, mera location change karo, mujhe paneer biryani khani hai, budget 500 rupees, bina pyaaz lehsun, chatpata, pehla wala, dusra add karo, pehla aur dusra dono add karo, order kar do, checkout, haan confirm karo, band karo.",
    );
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
        message: `Groq STT HTTP ${res.status}; falling back to browser speech recognition.`,
      });
    }

    const payload = (await res.json()) as { text?: string };
    return NextResponse.json({
      ok: true,
      transcript: normalizeVoiceTranscript(payload.text ?? ""),
      provider: "groq:whisper-large-v3-turbo",
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      fallback: "browser",
      message:
        err instanceof Error
          ? `${err.message}; falling back to browser speech recognition.`
          : "STT request failed; falling back to browser speech recognition.",
    });
  }
}

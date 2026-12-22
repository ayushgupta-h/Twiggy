import { NextResponse } from "next/server";
import { z } from "zod";
import { formatForSpeech } from "@/src/domain/speech";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ttsSchema = z.object({
  text: z.string().min(1).max(4000),
  language: z.string().optional().default("en-IN"),
});

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, fallback: "browser", message: "Invalid JSON body." },
      { status: 400 },
    );
  }

  const parsed = ttsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, fallback: "browser", message: "Invalid TTS payload." },
      { status: 400 },
    );
  }

  const speechText = formatForSpeech(parsed.data.text);
  if (!speechText) {
    return NextResponse.json({ ok: false, fallback: "browser", speechText: "" });
  }

  const provider = (process.env.TTS_PROVIDER ?? "cartesia").trim().toLowerCase();

  try {
    if (provider === "sarvam") {
      const apiKey = process.env.SARVAM_API_KEY?.trim();
      if (!apiKey) {
        return NextResponse.json({
          ok: false,
          fallback: "browser",
          speechText,
          message: "SARVAM_API_KEY not configured.",
        });
      }

      const res = await fetch("https://api.sarvam.ai/text-to-speech", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": apiKey,
        },
        body: JSON.stringify({
          inputs: [speechText],
          target_language_code: parsed.data.language || "en-IN",
          model: "bulbul:v4-flash",
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (!res.ok) {
        return NextResponse.json({
          ok: false,
          fallback: "browser",
          speechText,
          message: `Sarvam TTS HTTP ${res.status}.`,
        });
      }

      const payload = (await res.json()) as { audios?: string[] };
      const base64Audio = payload.audios?.[0];
      if (!base64Audio) {
        return NextResponse.json({ ok: false, fallback: "browser", speechText });
      }
      const audioBuffer = Buffer.from(base64Audio, "base64");
      return new Response(audioBuffer, {
        headers: {
          "Content-Type": "audio/wav",
          "Cache-Control": "no-store",
        },
      });
    }

    // Default: Cartesia sonic-3.6
    const cartesiaKey = process.env.CARTESIA_API_KEY?.trim();
    if (!cartesiaKey) {
      return NextResponse.json({
        ok: false,
        fallback: "browser",
        speechText,
        message: "CARTESIA_API_KEY not configured.",
      });
    }

    const res = await fetch("https://api.cartesia.ai/tts/bytes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": cartesiaKey,
        "Cartesia-Version": "2024-06-10",
      },
      body: JSON.stringify({
        model_id: "sonic-3.6",
        transcript: speechText,
        voice: {
          mode: "id",
          id: "a0e99841-438c-4a64-b679-ae501e7d6091",
        },
        output_format: {
          container: "mp3",
          encoding: "mp3",
          sample_rate: 24000,
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      return NextResponse.json({
        ok: false,
        fallback: "browser",
        speechText,
        message: `Cartesia TTS HTTP ${res.status}.`,
      });
    }

    const buf = await res.arrayBuffer();
    return new Response(buf, {
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      fallback: "browser",
      speechText,
      message: err instanceof Error ? err.message : "TTS upstream failure.",
    });
  }
}

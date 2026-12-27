import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GET,
  GNANI_STT_MODEL,
  GNANI_STT_URL,
  POST,
} from "@/app/api/voice/transcribe/route";
import { parseHinglishIntent } from "@/src/domain/hinglish";

function makeAudioRequest(
  bytes = 512,
  mimeType = "audio/webm",
  fieldName = "audio_file",
): Request {
  const fd = new FormData();
  const payload = new Uint8Array(bytes).fill(7);
  fd.append(fieldName, new Blob([payload], { type: mimeType }), "clip.webm");
  return new Request("http://localhost:3000/api/voice/transcribe", {
    method: "POST",
    body: fd,
  });
}

describe("Gnani.ai Prisma v3.0 /api/voice/transcribe", () => {
  const originalGnani = process.env.GNANI_API_KEY;
  const originalGroq = process.env.GROQ_API_KEY;
  const originalFormat = process.env.GNANI_STT_FORMAT;
  const originalLang = process.env.GNANI_LANGUAGE_CODE;

  beforeEach(() => {
    process.env.GNANI_API_KEY = "test-gnani-key-123";
    delete process.env.GROQ_API_KEY;
    delete process.env.GNANI_STT_FORMAT;
    delete process.env.GNANI_LANGUAGE_CODE;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalGnani === undefined) delete process.env.GNANI_API_KEY;
    else process.env.GNANI_API_KEY = originalGnani;
    if (originalGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = originalGroq;
    if (originalFormat === undefined) delete process.env.GNANI_STT_FORMAT;
    else process.env.GNANI_STT_FORMAT = originalFormat;
    if (originalLang === undefined) delete process.env.GNANI_LANGUAGE_CODE;
    else process.env.GNANI_LANGUAGE_CODE = originalLang;
  });

  it("reports gnani-prisma-v3 in GET when GNANI_API_KEY is configured", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      provider: string;
      gnani_configured: boolean;
      server_stt_configured: boolean;
    };
    expect(json.ok).toBe(true);
    expect(json.provider).toBe("gnani-prisma-v3");
    expect(json.gnani_configured).toBe(true);
    expect(json.server_stt_configured).toBe(true);
  });

  it("sends multipart audio_file, model=prisma-v3.0, language_code, format, and X-API-Key-ID to Gnani REST endpoint", async () => {
    let capturedUrl = "";
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: FormData | null = null;

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = init?.body as FormData;
      return new Response(
        JSON.stringify({
          success: true,
          transcript: "Mujhe kuch meetha khana hai",
          detected_language_code: "hi-IN",
          model: "prisma-v3.0",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const res = await POST(makeAudioRequest(1024, "audio/webm;codecs=opus"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      ok: boolean;
      transcript: string;
      detected_language_code: string | null;
      provider: string;
    };

    expect(capturedUrl).toBe(GNANI_STT_URL);
    expect(capturedHeaders["X-API-Key-ID"]).toBe("test-gnani-key-123");
    expect(capturedBody).toBeInstanceOf(FormData);
    expect(capturedBody!.get("model")).toBe(GNANI_STT_MODEL);
    expect(capturedBody!.get("language_code")).toBe("hi-IN,en-IN");
    expect(capturedBody!.get("format")).toBe("codemix");
    expect(capturedBody!.get("audio_file")).toBeInstanceOf(Blob);

    expect(json).toEqual({
      ok: true,
      transcript: "Mujhe kuch meetha khana hai",
      detected_language_code: "hi-IN",
      provider: "gnani-prisma-v3",
    });
  });

  it("handles all 4 Hinglish food voice commands cleanly through downstream intent parsing", async () => {
    const cases = [
      {
        transcript: "Mujhe kuch meetha khana hai",
        lang: "hi-IN",
        check: (t: string) => {
          const p = parseHinglishIntent(t);
          expect(p.cuisinePreference).toBe("Desserts");
          expect(p.isSweetCraving).toBe(true);
        },
      },
      {
        transcript: "Reorder my last meal",
        lang: "en-IN",
        check: (t: string) => {
          expect(parseHinglishIntent(t).isReorderIntent).toBe(true);
        },
      },
      {
        transcript: "Mujhe mera cart dikhao",
        lang: "hi-IN",
        check: (t: string) => {
          expect(parseHinglishIntent(t).isViewCartIntent).toBe(true);
        },
      },
      {
        transcript: "Bhai bina pyaaz lehsun kuch chatpata 350 ke andar dikhao",
        lang: "hi-IN",
        check: (t: string) => {
          const p = parseHinglishIntent(t);
          expect(p.diet).toBe("jain");
          expect(p.minSpice).toBe(4);
          expect(p.maxPrice).toBe(350);
        },
      },
    ];

    for (const c of cases) {
      vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            transcript: c.transcript,
            detected_language_code: c.lang,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
      const res = await POST(makeAudioRequest(512, "audio/wav"));
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        ok: boolean;
        transcript: string;
        detected_language_code: string | null;
        provider: string;
      };
      expect(json.ok).toBe(true);
      expect(json.provider).toBe("gnani-prisma-v3");
      expect(json.detected_language_code).toBe(c.lang);
      c.check(json.transcript);
    }
  });

  it("returns HTTP 200 with empty transcript for silence or clips < 0.1s", async () => {
    // Tiny clip (<100 bytes) skips upstream call cleanly
    const tinyFetch = vi.spyOn(globalThis, "fetch");
    const tinyRes = await POST(makeAudioRequest(20, "audio/webm"));
    expect(tinyRes.status).toBe(200);
    expect(await tinyRes.json()).toEqual({
      ok: true,
      transcript: "",
      detected_language_code: null,
      provider: "gnani-prisma-v3",
    });
    expect(tinyFetch).not.toHaveBeenCalled();

    // Upstream returns empty transcript for silent audio
    tinyFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, transcript: "" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    const silentRes = await POST(makeAudioRequest(1024, "audio/ogg"));
    expect(silentRes.status).toBe(200);
    expect(await silentRes.json()).toEqual({
      ok: true,
      transcript: "",
      detected_language_code: null,
      provider: "gnani-prisma-v3",
    });
  });

  it("falls back cleanly to browser Web Speech API when GNANI_API_KEY is unset", async () => {
    delete process.env.GNANI_API_KEY;
    const res = await POST(makeAudioRequest(512, "audio/webm"));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; fallback: string };
    expect(json.ok).toBe(false);
    expect(json.fallback).toBe("browser");
  });

  it("falls back cleanly when Gnani returns 5xx or throws a network/timeout error", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock.mockResolvedValueOnce(new Response("Upstream error", { status: 503 }));
    const res503 = await POST(makeAudioRequest(512, "audio/mp4"));
    expect(res503.status).toBe(200);
    const json503 = (await res503.json()) as { ok: boolean; fallback: string };
    expect(json503.ok).toBe(false);
    expect(json503.fallback).toBe("browser");

    fetchMock.mockRejectedValueOnce(new Error("Request timed out"));
    const resErr = await POST(makeAudioRequest(512, "audio/webm"));
    expect(resErr.status).toBe(200);
    const jsonErr = (await resErr.json()) as { ok: boolean; fallback: string };
    expect(jsonErr.ok).toBe(false);
    expect(jsonErr.fallback).toBe("browser");
  });
});

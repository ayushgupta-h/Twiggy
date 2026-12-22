/**
 * Transforms Markdown/rich chat output into a crisp 1-2 sentence spoken summary
 * optimized for Indian English/Hinglish TTS engines (Cartesia / Sarvam / Web Speech).
 */
export function formatForSpeech(markdown: string): string {
  if (!markdown) return "";

  let text = markdown;

  // Strip fenced code blocks & inline JSON blobs
  text = text.replace(/```[\s\S]*?```/g, " ");
  text = text.replace(/\{[^{}]{12,}\}/g, " ");

  // Strip markdown tables
  text = text.replace(/\|[^\n]+\|/g, " ");
  text = text.replace(/^[\s|:-]+$/gm, " ");

  // Strip markdown links -> keep label
  text = text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");

  // Strip headings, bold/italic, inline code, blockquotes, list bullets
  text = text.replace(/^#{1,6}\s*/gm, "");
  text = text.replace(/[*_`~>]+/g, "");
  text = text.replace(/^\s*[-+•]\s+/gm, "");
  text = text.replace(/^\s*\d+\.\s+/gm, "");

  // Normalize rupee currency symbols -> "Rs. 285"
  text = text.replace(/₹\s*(\d[\d,]*(?:\.\d+)?)/g, (_m, amt: string) => {
    return `Rs. ${amt.replace(/,/g, "")}`;
  });
  text = text.replace(/\bINR\s*(\d[\d,]*(?:\.\d+)?)/gi, (_m, amt: string) => {
    return `Rs. ${amt.replace(/,/g, "")}`;
  });

  // Space out alphanumeric order IDs like TWG-4829 -> "T W G, 4 8 2 9"
  text = text.replace(/\b([A-Z]{2,4})-(\d{3,6})\b/g, (_m, prefix: string, digits: string) => {
    return `${prefix.split("").join(" ")}, ${digits.split("").join(" ")}`;
  });

  // Remove emojis / pictographs
  text = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "");

  // Collapse whitespace
  text = text.replace(/\s+/g, " ").trim();

  if (!text) return "";

  // Keep at most 2 crisp sentences without splitting on "Rs." abbreviation
  const protectedText = text.replace(/\bRs\.\s+/g, "Rs\u0000 ");
  const sentences = protectedText.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [protectedText];
  let summary = sentences
    .slice(0, 2)
    .join(" ")
    .replace(/Rs\u0000 /g, "Rs. ")
    .trim();

  if (summary.length > 280) {
    summary = `${summary.slice(0, 277).replace(/\s+\S*$/, "")}.`;
  }

  return summary;
}

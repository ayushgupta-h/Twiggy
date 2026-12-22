import { describe, expect, it } from "vitest";
import { formatForSpeech } from "@/src/domain/speech";

describe("formatForSpeech", () => {
  it("strips markdown, normalizes rupees, and spaces order IDs", () => {
    const input = `### Order Confirmed!
Your order **TWG-4829** for ₹285 is placed.
| Item | Qty |
| --- | --- |
| Dosa | 1 |
\`\`\`json
{"ok": true}
\`\`\`
Estimated arrival in 22 mins. Enjoy your meal! Extra third sentence dropped.`;

    const spoken = formatForSpeech(input);
    expect(spoken).not.toContain("#");
    expect(spoken).not.toContain("**");
    expect(spoken).not.toContain("|");
    expect(spoken).not.toContain("```");
    expect(spoken).toContain("Rs. 285");
    expect(spoken).toContain("T W G, 4 8 2 9");
    expect(spoken).not.toContain("Extra third sentence");
  });
});

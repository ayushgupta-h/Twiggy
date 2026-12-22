import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeDirection, FOOD_WORLDS } from "@/src/data/landing-worlds";

describe("landing food worlds", () => {
  it("defines 5 distinct worlds with valid hex themes, prompts, and image assets", () => {
    expect(FOOD_WORLDS).toHaveLength(5);
    const ids = new Set<string>();

    for (const world of FOOD_WORLDS) {
      expect(ids.has(world.id)).toBe(false);
      ids.add(world.id);
      expect(world.bgText.trim().length).toBeGreaterThan(0);
      expect(world.geniePrompt.trim().length).toBeGreaterThan(0);
      expect(world.theme.bg).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(world.theme.bgSecondary).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(world.theme.accent).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(world.theme.glow).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(world.ingredients.length).toBeGreaterThanOrEqual(6);

      const diskPath = path.resolve(process.cwd(), "public", world.image.replace(/^\/+/, ""));
      expect(existsSync(diskPath)).toBe(true);
    }
  });

  it("computes smooth forward, backward, and wrap-around transition directions", () => {
    expect(computeDirection(0, 1, 5)).toBe(1);
    expect(computeDirection(1, 4, 5)).toBe(1);
    expect(computeDirection(4, 0, 5)).toBe(1);
    expect(computeDirection(4, 3, 5)).toBe(-1);
    expect(computeDirection(3, 0, 5)).toBe(-1);
    expect(computeDirection(0, 4, 5)).toBe(-1);
  });
});

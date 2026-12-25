import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SUPPORTED_CITIES } from "@/src/domain/cities";
import {
  TWIGGY_CITIES,
  TWIGGY_LANDING_ASSETS,
  TWIGGY_MENU_LINKS,
  TWIGGY_STATS,
} from "@/src/data/twiggy-landing-data";
import {
  __resetAppReadyForTests,
  isAppReady,
  markAppReady,
  onAppReady,
} from "@/src/lib/appReady";

const ROOT = process.cwd();

describe("Twiggy Foodora landing data & assets", () => {
  it("covers all 6 verified dataset cities with unique images and prompts", () => {
    const landingCities = TWIGGY_CITIES.map((c) => c.city).sort();
    expect(landingCities).toEqual([...SUPPORTED_CITIES].sort());
    expect(new Set(TWIGGY_CITIES.map((c) => c.image)).size).toBe(6);
    for (const city of TWIGGY_CITIES) {
      expect(city.kitchens).toBe(20);
      expect(city.dishes).toBe(500);
      expect(city.prompt.length).toBeGreaterThan(10);
    }
  });

  it("references only existing image files on disk under public/", () => {
    for (const asset of new Set(TWIGGY_LANDING_ASSETS)) {
      const diskPath = path.join(ROOT, "public", asset.replace(/^\//, ""));
      expect(fs.existsSync(diskPath), `Missing image asset: ${diskPath}`).toBe(true);
    }
  });

  it("contains zero hero-woman or Foodora leftovers in landing code and data", () => {
    const landingDir = path.join(ROOT, "components", "landing");
    const files = [
      ...fs.readdirSync(landingDir).map((f) => path.join(landingDir, f)),
      path.join(ROOT, "src", "data", "twiggy-landing-data.ts"),
    ];
    for (const filePath of files) {
      const text = fs.readFileSync(filePath, "utf8");
      const base = path.basename(filePath);
      expect(text, `Found hero-woman reference in ${base}`).not.toMatch(/hero-woman/i);
      if (base !== "TwiggyFoodoraLanding.tsx") {
        expect(text, `Found foodora reference in ${base}`).not.toMatch(/foodora/i);
      } else {
        expect(text.replace(/TwiggyFoodoraLanding/g, "")).not.toMatch(/foodora/i);
      }
    }
  });

  it("exposes verified dataset stats and menu overlay links", () => {
    const byKey = Object.fromEntries(TWIGGY_STATS.map((s) => [s.key, s.value]));
    expect(byKey.dishes).toBe(3000);
    expect(byKey.kitchens).toBe(120);
    expect(byKey.tools).toBe(13);
    expect(TWIGGY_MENU_LINKS.length).toBe(5);
  });

  it("coordinates appReady subscribers cleanly and resets", () => {
    __resetAppReadyForTests();
    expect(isAppReady()).toBe(false);
    let fired = 0;
    const unsub = onAppReady(() => {
      fired += 1;
    });
    expect(fired).toBe(0);
    markAppReady();
    expect(isAppReady()).toBe(true);
    expect(fired).toBe(1);
    onAppReady(() => {
      fired += 1;
    });
    expect(fired).toBe(2);
    unsub();
    __resetAppReadyForTests();
    expect(isAppReady()).toBe(false);
  });
});

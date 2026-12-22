import { describe, expect, it } from "vitest";
import { classifyWmoWeather, getCityWeather, getMealWindow } from "@/src/domain/weather";

describe("weather & IST meal window engine", () => {
  it("maps IST hours to exact meal windows", () => {
    expect(getMealWindow(8, 30)).toBe("Breakfast");
    expect(getMealWindow(13, 0)).toBe("Lunch");
    expect(getMealWindow(17, 15)).toBe("Evening Chai");
    expect(getMealWindow(20, 30)).toBe("Dinner");
    expect(getMealWindow(23, 45)).toBe("Late Night");
    expect(getMealWindow(1, 30)).toBe("Late Night");
  });

  it("classifies WMO codes and temperature thresholds", () => {
    expect(classifyWmoWeather(63, 25, 5).condition).toBe("rain_storm");
    expect(classifyWmoWeather(0, 36, 0).condition).toBe("heatwave");
    expect(classifyWmoWeather(1, 19, 0).condition).toBe("cool");
    expect(classifyWmoWeather(1, 27, 0).condition).toBe("pleasant");
  });

  it("supports deterministic demo weather overrides without network calls", async () => {
    const rain = await getCityWeather("Mumbai", "monsoon_rain");
    expect(rain.source).toBe("override");
    expect(rain.condition).toBe("rain_storm");
    expect(rain.attribution).toContain("Open-Meteo");

    const hot = await getCityWeather("Delhi", "heatwave_38");
    expect(hot.condition).toBe("heatwave");
    expect(hot.temperature_c).toBe(38);

    const late = await getCityWeather("Bengaluru", "late_night");
    expect(late.meal_window).toBe("Late Night");
  });
});

import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SPLASH_SIZES, startupImage } from "@/lib/splash";

describe("launch images", () => {
  it("names every image in public/splash, and only those", () => {
    const files = readdirSync("public/splash").filter((f) => f.endsWith(".png")).map((f) => `/splash/${f}`);
    expect(startupImage.map((s) => s.url).sort()).toEqual(files.sort());
  });
  it("has one light and one dark image per size", () => {
    expect(startupImage).toHaveLength(SPLASH_SIZES.length * 2);
  });
  it("matches the iPhone 17 screen exactly", () => {
    expect(startupImage).toContainEqual({
      url: "/splash/light-1206x2622.png",
      media: "(device-width: 402px) and (device-height: 874px) and (-webkit-device-pixel-ratio: 3) and (prefers-color-scheme: light)",
    });
  });
});

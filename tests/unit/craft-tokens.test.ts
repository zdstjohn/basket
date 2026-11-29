import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contrastRatio, parseAutoTokens, parseTokens } from "@/lib/design/contrast";
import { accentFor, HERO_TAPE } from "@/lib/week/accent";
import { DAY_IDS } from "@/lib/week/format";

/** The craft layer (audit 2): ground textures, printed photos, tape and pins. docs/design/tokens-2.md */

const css = readFileSync("app/globals.css", "utf8");
const t = parseTokens(css);

const svgOf = (token: string): string => {
  const m = /^url\("data:image\/svg\+xml,(.+)"\)$/.exec(token);
  if (!m) throw new Error(`not an inline SVG url(): ${token.slice(0, 40)}`);
  return decodeURIComponent(m[1]);
};
const hex = (c: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as [number, number, number];
const toHex = (c: number[]): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0").toUpperCase()).join("")}`;
const over = (top: number[], a: number, under: number[]) => under.map((u, i) => u * (1 - a) + top[i] * a);

/** Each feColorMatrix's constant color (0-255) and the cap of the feFuncA table that follows it, in order. */
function layers(svg: string): { rgb: number[]; cap: number }[] {
  const colors = [...svg.matchAll(/feColorMatrix values='([^']+)'/g)].map((m) => {
    const v = m[1].trim().split(/\s+/).map(Number);
    return [v[4], v[9], v[14]].map((x) => x * 255);
  });
  const caps = [...svg.matchAll(/feFuncA type='table' tableValues='0 ([\d.]+)'/g)].map((m) => Number(m[1]));
  expect(caps).toHaveLength(colors.length);
  return colors.map((rgb, i) => ({ rgb, cap: caps[i] }));
}

const TEXT_ON_GROUND = ["ink", "ink-soft", "accent", "sale", "error", "price", "estimate"];

describe("ground textures", () => {
  const paper = svgOf(t.light["texture-paper"]);
  const iron = svgOf(t.light["texture-iron"]);

  it("are inline, tiny (under 10 KB together) and tile without seams", () => {
    const bytes = Buffer.byteLength(t.light["texture-paper"]) + Buffer.byteLength(t.light["texture-iron"]);
    expect(bytes).toBeLessThan(10 * 1024);
    for (const svg of [paper, iron]) expect(svg).toMatch(/stitchTiles='stitch'/);
    expect(t.light.texture).toBe("var(--bk-texture-paper)");
    expect(t.dark.texture).toBe("var(--bk-texture-iron)");
  });

  it("the paper grain only darkens, by at most the documented bound, which stays under 3% luminance contrast", () => {
    const [grain] = layers(paper);
    const ground = hex(t.light.ground);
    const darkest = toHex(over(grain.rgb, grain.cap, ground));
    expect(darkest).toBe(t.light["texture-darkest"]);
    expect(t.light["texture-lightest"]).toBe(t.light.ground);
    expect(contrastRatio(t.light["texture-lightest"], t.light["texture-darkest"])).toBeLessThanOrEqual(1.03);
  });

  it("the iron's bounds are its brightest rust mottle and its deepest grain speck", () => {
    const [mottle, grain] = layers(iron);
    const ground = hex(t.dark.ground);
    expect(toHex(over(mottle.rgb, mottle.cap, ground))).toBe(t.dark["texture-lightest"]);
    expect(toHex(over(grain.rgb, grain.cap, ground))).toBe(t.dark["texture-darkest"]);
  });

  for (const look of ["light", "dark"] as const)
    for (const fg of TEXT_ON_GROUND)
      for (const edge of ["texture-darkest", "texture-lightest"])
        it(`${look}: ${fg} keeps AA (4.5) on the ${edge.slice(8)} point of the texture`, () =>
          expect(contrastRatio(t[look][fg], t[look][edge])).toBeGreaterThanOrEqual(4.5));

  it("every craft token the dark look changes is also in the auto block", () => {
    const auto = parseAutoTokens(css);
    for (const k of ["texture", "texture-size", "texture-darkest", "texture-lightest", "shadow-print", "tape", "pin"]) expect(auto[k]).toBe(t.dark[k]);
  });
});

describe("pins and tape", () => {
  it("each weekday has a fixed accent, and pins and tape alternate through the week", () => {
    const kinds = DAY_IDS.map((d) => accentFor(d).kind);
    expect(kinds).toEqual(["tape", "pin", "tape", "pin", "tape", "pin", "tape"]);
    expect(DAY_IDS.map((d) => accentFor(d))).toEqual(DAY_IDS.map((d) => accentFor(d)));
    for (const d of DAY_IDS) if (accentFor(d).kind === "pin") expect(accentFor(d).tilt).toBe(0);
  });

  it("tilts stay small (restraint) and the hero's tape is one strip", () => {
    for (const d of DAY_IDS) expect(Math.abs(accentFor(d).tilt)).toBeLessThanOrEqual(5);
    expect(HERO_TAPE.kind).toBe("tape");
  });
});

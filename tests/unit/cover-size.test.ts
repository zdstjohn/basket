import { describe, expect, it } from "vitest";
import { coverFont, coverLines } from "@/lib/week/cover";

describe("a dinner's name on its cover", () => {
  it("knows how many lines the name takes", () => {
    expect(coverLines("Tacos")).toBe(1);
    expect(coverLines("Nothing planned tonight")).toBe(3);
  });

  it("is held by the cover's height as well as its width", () => {
    expect(coverFont("Nothing planned tonight")).toContain("100cqh");
    expect(coverFont("Nothing planned tonight")).toContain("--bk-cover-u, 1cqw");
  });
});

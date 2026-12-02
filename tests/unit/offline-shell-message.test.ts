import { describe, expect, it } from "vitest";
import { isKeptMessage } from "@/components/useOfflineShell";

describe("isKeptMessage", () => {
  it("is true only for this page's ok reply", () => {
    expect(isKeptMessage({ type: "precached", page: "/cook", ok: true }, "/cook")).toBe(true);
    expect(isKeptMessage({ type: "precached", page: "/cook", ok: false }, "/cook")).toBe(false);
    expect(isKeptMessage({ type: "precached", page: "/list", ok: true }, "/cook")).toBe(false);
    expect(isKeptMessage({ type: "precached" }, "/list")).toBe(false);
    expect(isKeptMessage(null, "/list")).toBe(false);
  });
});

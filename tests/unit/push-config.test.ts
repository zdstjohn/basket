import { describe, expect, it } from "vitest";
import { pushConfigured } from "@/lib/push/config";

describe("pushConfigured", () => {
  it("is off until a notification key is set (the reminders switch stays hidden)", () => {
    expect(pushConfigured(undefined)).toBe(false);
    expect(pushConfigured("")).toBe(false);
    expect(pushConfigured("   ")).toBe(false);
  });
  it("is on once the public key is set", () => {
    expect(pushConfigured("BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM")).toBe(true);
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { todayIn, weekStartFor } from "@/lib/domain/weeks";

describe("asking what day it is", () => {
  afterEach(() => vi.restoreAllMocks());

  it("makes one formatter per time zone, however often it is asked", () => {
    const made = vi.spyOn(Intl, "DateTimeFormat");
    const now = new Date("2026-12-30T07:30:00Z");
    for (let i = 0; i < 20; i++) {
      expect(todayIn("America/Boise", now)).toBe("2026-12-30");
      expect(weekStartFor(now, "sun", "America/Boise")).toBe("2026-12-27");
    }
    expect(made).toHaveBeenCalledTimes(1);
  });

  it("keeps each zone's own date", () => {
    const now = new Date("2026-01-05T02:00:00Z");
    expect(todayIn("Asia/Tokyo", now)).toBe("2026-01-05");
    expect(todayIn("America/Los_Angeles", now)).toBe("2026-01-04");
  });
});

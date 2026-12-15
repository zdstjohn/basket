import { describe, expect, it } from "vitest";
import { budgetFill } from "@/components/BudgetSentence";

describe("budgetFill", () => {
  it("is the share of the target spent", () => {
    expect(budgetFill(8420, 20000)).toBe(42);
    expect(budgetFill(0, 20000)).toBe(0);
  });
  it("stops at the target, however far past it", () => {
    expect(budgetFill(22600, 20000)).toBe(100);
  });
  it("is empty with no target or a bad number", () => {
    expect(budgetFill(5000, 0)).toBe(0);
    expect(budgetFill(Number.NaN, 20000)).toBe(0);
  });
});

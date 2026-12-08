// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BasicEditor } from "@/components/basics/BasicEditor";
import { BREAKFASTS, LUNCH_MAINS, LUNCH_SIDES, LUNCH_SNACKS } from "@/lib/domain/basic-picks";
import { planBasic, weekIndex, type Basic, type BasicSlot, type Pick } from "@/lib/domain/basics";
import { breakfastWeekLine } from "@/lib/week/basics-copy";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";
import { familyOfFive } from "@/lib/fixtures/household";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

// A fixed Monday; the week after it has the other parity, so a two-pick breakfast swaps days.
const WEEK_START = "2026-12-07";
const NEXT_WEEK_START = "2026-12-14";
const week: Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const text = () => host.textContent ?? "";
const btn = (name: string | RegExp) => {
  const b = [...host.querySelectorAll<HTMLButtonElement>("button")].find((x) =>
    typeof name === "string" ? (x.getAttribute("aria-label") ?? x.textContent) === name : name.test(x.getAttribute("aria-label") ?? x.textContent ?? ""),
  );
  if (!b) throw new Error(`no button ${String(name)}`);
  return b;
};
const tap = async (name: string | RegExp) => act(async () => btn(name).click());
const type = async (label: string, value: string) => {
  const input = [...host.querySelectorAll("label")].find((l) => l.textContent === label)!.control as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const son = familyOfFive.find((p) => p.id === "son")!;
const dau4 = familyOfFive.find((p) => p.id === "daughter-4")!;

type Props = Partial<React.ComponentProps<typeof BasicEditor>>;
const show = async (o: Props & { slot?: BasicSlot } = {}) => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  const el: ReactElement = (
    <BasicEditor
      slot="lunch" person={son} people={familyOfFive} initial={null} weekDays={week} weekStart={WEEK_START} daysOff={[]} staples={[]}
      offline={false} onSave={onSave} onClose={onClose} {...o}
    />
  );
  await act(async () => root.render(el));
  return { onSave, onClose };
};
const pressed = (name: string) => btn(name).getAttribute("aria-pressed");
const by = (arr: readonly Pick[], n: string) => arr.find((x) => x.name === n)!;

describe("BasicEditor lunchbox", () => {
  it("starts Mon to Fri, reads the empty box, then counts lunchboxes and saves the four picks with foods", async () => {
    const { onSave, onClose } = await show();
    expect(["Mon", "Tue", "Wed", "Thu", "Fri"].map(pressed)).toEqual(["true", "true", "true", "true", "true"]);
    expect([pressed("Sat"), pressed("Sun")]).toEqual(["false", "false"]);
    expect(text()).toContain("Pick at least one main to start.");
    expect(text()).toContain("Sides and snacks can wait.");
    for (const n of ["Turkey sandwich", "Cheese quesadilla", "Apple", "Granola bar"]) await tap(n);
    expect(text()).toContain("This week: 5 lunchboxes.");
    await tap("Save");
    expect(onSave).toHaveBeenCalledWith({
      days: ["mon", "tue", "wed", "thu", "fri"],
      picks: [by(LUNCH_MAINS, "Turkey sandwich"), by(LUNCH_MAINS, "Cheese quesadilla"), by(LUNCH_SIDES, "Apple"), by(LUNCH_SNACKS, "Granola bar")],
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("drops days off from the count and says so", async () => {
    await show({ daysOff: ["thu", "fri"] });
    await tap("Turkey sandwich");
    expect(text()).toContain("This week: 3 lunchboxes.");
    expect(text()).toContain("No school Thursday and Friday.");
  });

  it("shows the labels line before anything is picked, marks the nut chip, and keeps it picked", async () => {
    const people = familyOfFive.map((p) => (p.id === dau4.id ? { ...p, allergies: ["tree nuts"] } : p));
    await show({ person: people.find((p) => p.id === dau4.id)!, people });
    expect(text()).toContain("Packaged foods vary. Check every label.");
    expect(btn("Trail mix, allergy warning").getAttribute("aria-pressed")).toBe("false");
    expect(btn("Trail mix, allergy warning").className).toContain("border-error");
    expect(text()).not.toContain("Tree nut allergy");
    await tap("Trail mix, allergy warning");
    expect(btn("Trail mix, allergy warning").getAttribute("aria-pressed")).toBe("true");
    expect(text()).toContain("Tree nut allergy: Daughter (4)");
    expect(text()).toContain("Trail mix often has tree nuts. Check labels.");
  });

  it("has neither mark nor standing line for a child with no allergy", async () => {
    await show();
    expect(text()).not.toContain("Packaged foods vary");
    expect(host.querySelector("[aria-label$='allergy warning']")).toBeNull();
  });

  it("says what a child won't eat", async () => {
    const people = familyOfFive.map((p) => (p.id === "son" ? { ...p, dislikes: ["yogurt"] } : p));
    await show({ person: people.find((p) => p.id === "son")!, people });
    await tap("Yogurt");
    expect(text()).toContain("Has yogurt. Son won’t eat it.");
  });

  it("adds your own food as a picked chip, with a closed list of units", async () => {
    const { onSave } = await show();
    const own = [...host.querySelectorAll("button")].filter((b) => b.textContent === "+ Your own");
    expect(own).toHaveLength(3);
    await act(async () => own[2].click());
    expect([...host.querySelectorAll("[role='radio']")].map((r) => r.textContent)).toEqual(["each", "oz", "cup"]);
    expect(text()).toContain("Each is one whole item, like one apple or one cheese stick.");
    await tap("Add to snacks");
    expect(host.querySelector("[role='alert']")?.textContent).toBe("Give it a name.");
    await type("What is it?", "Seaweed snacks");
    await type("In one lunchbox", "1");
    await tap("Add to snacks");
    expect(pressed("Seaweed snacks")).toBe("true");
    await tap("Seaweed snacks");
    expect(pressed("Seaweed snacks")).toBe("false");
    await tap("Seaweed snacks");
    await tap("Turkey sandwich");
    await tap("Save");
    const saved = onSave.mock.calls[0][0].picks;
    expect(saved.map((p: { name: string }) => p.name)).toEqual(["Turkey sandwich", "Seaweed snacks"]);
    expect(saved[1].foods).toEqual([{ canonical: "seaweed snacks", amount: 1, unit: "each", role: "other" }]);
  });

  it("offline disables the days, chips and Save and says why", async () => {
    await show({ offline: true });
    expect(text()).toContain("You’re offline. Connect to change this.");
    expect(btn("Save").disabled).toBe(true);
    expect(btn("Mon").disabled).toBe(true);
    expect(btn("Apple").disabled).toBe(true);
  });

  it("keeps the sheet open and says so when Save fails", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("x"));
    const { onClose } = await show({ onSave });
    await tap("Save");
    expect(host.querySelector("[role='alert']")?.textContent).toBe("That didn’t save. Try again.");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("notes an active staple that a pick also buys", async () => {
    const mom: Person[] = familyOfFive;
    await show({ slot: "breakfast", person: null, people: mom, staples: [{ canonical: "whole milk", active: true }] });
    await tap("Cereal and milk");
    expect(text()).toMatch(/is also in your staples/);
  });
});

describe("BasicEditor breakfast", () => {
  it("reads the week and saves the picked breakfasts", async () => {
    const initial: Basic = { id: "b", slot: "breakfast", personId: null, days: ["mon", "wed"], picks: [BREAKFASTS.find((b) => b.name === "Cereal and milk")!] };
    await show({ slot: "breakfast", person: null, initial });
    expect(pressed("Mon")).toBe("true");
    expect(pressed("Tue")).toBe("false");
    expect(text()).toContain("This week: cereal Mon and Wed.");
  });

  const twoPicks = (days: Day[]): Basic => ({
    id: "b", slot: "breakfast", personId: null, days,
    picks: ["Oatmeal with berries", "Eggs, toast and bacon"].map((n) => BREAKFASTS.find((b) => b.name === n)!),
  });
  it("names the same days as the list: even week", async () => {
    await show({ slot: "breakfast", person: null, initial: twoPicks(["mon", "tue", "wed", "thu", "fri"]), weekStart: WEEK_START });
    const planned = planBasic(twoPicks(["mon", "tue", "wed", "thu", "fri"]), ["mon", "tue", "wed", "thu", "fri"], weekIndex(WEEK_START) * 5);
    expect(text()).toContain(breakfastWeekLine(planned));
  });

  it("on the odd week the days differ, and still match the list", async () => {
    const days: Day[] = ["mon", "tue", "wed", "thu", "fri"];
    await show({ slot: "breakfast", person: null, initial: twoPicks(days), weekStart: WEEK_START });
    const a = text().match(/This week: [^.]*\./)![0];
    await show({ slot: "breakfast", person: null, initial: twoPicks(days), weekStart: NEXT_WEEK_START });
    const b = text().match(/This week: [^.]*\./)![0];
    expect(a).not.toBe(b);
    expect(b).toBe(breakfastWeekLine(planBasic(twoPicks(days), days, weekIndex(NEXT_WEEK_START) * 5)));
    expect(a).toBe(breakfastWeekLine(planBasic(twoPicks(days), days, weekIndex(WEEK_START) * 5)));
  });
});

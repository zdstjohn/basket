// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setDayOff = vi.fn();
vi.mock("@/lib/db/queries/basics", () => ({ setDayOff: (...a: unknown[]) => setDayOff(...a) }));

import { BasicsCard } from "@/components/basics/BasicsCard";
import { SchoolDaysSheet } from "@/components/basics/SchoolDaysSheet";
import { LUNCH_MAINS, LUNCH_SNACKS } from "@/lib/domain/basic-picks";
import { weekBasics, type Basic, type Pick } from "@/lib/domain/basics";
import type { Person } from "@/lib/domain/types";
import type { Day } from "@/lib/domain/weeks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  const proto = HTMLDialogElement.prototype as unknown as { showModal: () => void; close: () => void };
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const week: Day[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const school: Day[] = ["mon", "tue", "wed", "thu", "fri"];
const mk = (id: string, name: string, age: number, extra: Partial<Person> = {}): Person =>
  ({ id, name, age, diet: "none", appetite: 1, dislikes: [], ...extra }) as Person;
const people = [
  mk("son", "Son", 8),
  mk("d6", "Daughter", 6),
  mk("d4", "Daughter", 4, { allergies: ["tree nuts"] }),
];
const pick = (list: readonly Pick[], n: string) => list.find((p) => p.name === n)!;
const lunch = (id: string, picks: Pick[]): Basic => ({ id: `l-${id}`, slot: "lunch", personId: id, days: school, picks });
const plannedFor = (basics: Basic[], daysOff: Day[] = []) =>
  weekBasics(basics, people, week, { daysOff, breakfastPlanned: [], weekStart: "2026-11-23" }, () => "s").planned;
const text = () => host.textContent ?? "";
const click = async (el: Element) => act(async () => (el as HTMLElement).click());
const byText = (t: string) => [...host.querySelectorAll("button")].find((b) => b.textContent === t)!;

describe("BasicsCard", () => {
  const card = (o: Partial<React.ComponentProps<typeof BasicsCard>> = {}) => (
    <BasicsCard planned={[]} people={people} weekDays={week} daysOff={[]} addsCents={null} onSchoolDays={() => {}} {...o} />
  );

  it("draws nothing with nothing set up", async () => {
    await act(async () => root.render(card()));
    expect(host.querySelector("[data-testid='basics-card']")).toBeNull();
    expect(host.innerHTML).toBe("");
  });

  it("keeps the allergy line in view, the labels line once, and the adds line", async () => {
    const planned = plannedFor([
      lunch("son", [pick(LUNCH_MAINS, "PB&J")]),
      lunch("d4", [pick(LUNCH_MAINS, "PB&J"), pick(LUNCH_SNACKS, "Trail mix")]),
    ]);
    await act(async () => root.render(card({ planned, addsCents: 6412 })));
    expect(host.querySelector("[data-testid='basics-card']")).not.toBeNull();
    expect(text()).toContain("Tree nut allergy: Daughter (4)");
    expect(text().split("Packaged foods vary. Check every label.").length - 1).toBe(1);
    expect(text()).toContain("Breakfasts and lunchboxes add about $64.12 to this week’s list.");
    expect(text()).toContain("School Mon to Fri");
  });

  it("omits the adds line at zero or unknown, and Change calls onSchoolDays", async () => {
    const onSchoolDays = vi.fn();
    const planned = plannedFor([lunch("son", [pick(LUNCH_MAINS, "PB&J")])]);
    await act(async () => root.render(card({ planned, addsCents: 0, onSchoolDays })));
    expect(text()).not.toContain("add about");
    await click(byText("Change"));
    expect(onSchoolDays).toHaveBeenCalledTimes(1);
  });
});

describe("SchoolDaysSheet", () => {
  const sheet = (o: Partial<React.ComponentProps<typeof SchoolDaysSheet>> = {}) => (
    <SchoolDaysSheet
      sb={{} as never} weekId="w1" weekStart="2026-11-23" weekDays={week} schoolDays={school} daysOff={[]}
      countFor={(off) => school.filter((d) => !off.includes(d)).length} usual={5} offline={false}
      onClose={() => {}} onChanged={async () => {}} {...o}
    />
  );
  const choice = (day: string, label: string) =>
    [...host.querySelectorAll(`[role='radiogroup'][aria-label='${day}'] [role='radio']`)].find((b) => b.textContent === label)!;

  it("saves a tap at once, then reloads", async () => {
    setDayOff.mockResolvedValue(["thu"]);
    const onChanged = vi.fn().mockResolvedValue(undefined);
    await act(async () => root.render(sheet({ onChanged })));
    expect(text()).toContain("5 lunchboxes this week.");
    await click(choice("Thursday", "No school"));
    expect(setDayOff).toHaveBeenCalledWith({}, "w1", "thu", true);
    expect(onChanged).toHaveBeenCalled();
  });

  it("puts the row back and says so when the save fails", async () => {
    setDayOff.mockRejectedValue(new Error("x"));
    await act(async () => root.render(sheet()));
    await click(choice("Thursday", "No school"));
    expect(choice("Thursday", "School").getAttribute("aria-checked")).toBe("true");
    expect(host.querySelector("[role='alert']")?.textContent).toBe("That didn’t save. Try again.");
  });

  it("disables both choices offline and says so", async () => {
    await act(async () => root.render(sheet({ offline: true })));
    expect(choice("Thursday", "School").getAttribute("aria-disabled")).toBe("true");
    expect(choice("Thursday", "No school").getAttribute("aria-disabled")).toBe("true");
    expect(text()).toContain("You’re offline. Connect to change this.");
    await click(choice("Thursday", "No school"));
    expect(setDayOff).not.toHaveBeenCalled();
  });

  it("reads the lunchboxes lost to a day off", async () => {
    await act(async () => root.render(sheet({ daysOff: ["thu", "fri"], usual: 12, countFor: () => 7 })));
    expect(text()).toContain("7 lunchboxes this week, down from 12. Next week is back to normal.");
  });
});

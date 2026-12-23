// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const listBasics = vi.fn();
const listStaples = vi.fn();
const findWeek = vi.fn();
vi.mock("@/lib/db/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("@/lib/db/queries/basics", () => ({ listBasics: (...a: unknown[]) => listBasics(...a) }));
vi.mock("@/lib/db/queries/list", () => ({ listStaples: (...a: unknown[]) => listStaples(...a) }));
vi.mock("@/lib/db/queries/weeks", () => ({ findWeek: (...a: unknown[]) => findWeek(...a) }));
vi.mock("@/lib/realtime", () => ({ subscribeHousehold: () => () => {} }));

import { BasicsSection } from "@/components/basics/BasicsSection";
import { PickFlagLines } from "@/components/basics/PickFlagLines";
import type { Household } from "@/lib/db/rows";
import { LUNCH_SNACKS } from "@/lib/domain/basic-picks";
import type { Basic } from "@/lib/domain/basics";
import type { Person } from "@/lib/domain/types";
import { familyOfFive } from "@/lib/fixtures/household";
import { LABELS_LINE, LOAD_FAILED, NO_CHILDREN } from "@/lib/week/basics-copy";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  listBasics.mockResolvedValue([]);
  listStaples.mockResolvedValue([]);
  findWeek.mockResolvedValue(null);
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

const household = { id: "h1", week_start: "mon", time_zone: "America/Los_Angeles" } as unknown as Household;
const render = async (el: ReactElement) => {
  await act(async () => root.render(el));
};
const text = () => host.textContent ?? "";
const rows = () => [...host.querySelectorAll<HTMLButtonElement>("button[data-testid='basics-row']")];
const snack = (name: string) => {
  const p = LUNCH_SNACKS.find((x) => x.name === name);
  if (!p) throw new Error(name);
  return p;
};

describe("BasicsSection", () => {
  it("shows a breakfast row and a lunchbox row for each child, none set up", async () => {
    await render(<BasicsSection household={household} people={familyOfFive} />);
    expect(host.querySelector("section")?.getAttribute("aria-label")).toBe("Breakfasts and lunches");
    expect(rows().map((r) => r.textContent)).toEqual([
      expect.stringContaining("Weekday breakfasts"),
      expect.stringContaining("Son’s lunchbox"),
      expect.stringContaining("Daughter (6)’s lunchbox"),
      expect.stringContaining("Daughter (4)’s lunchbox"),
    ]);
    // Once a row, and once in the line that opens the section.
    expect(text().match(/Not set up yet/g)).toHaveLength(5);
    expect(text().match(/Set up(?! yet)/g)).toHaveLength(4);
    expect(rows().every((r) => !r.disabled)).toBe(true);
  });

  it("with only adults says there are no children", async () => {
    await render(<BasicsSection household={household} people={familyOfFive.slice(0, 2)} />);
    expect(rows()).toHaveLength(1);
    expect(text()).toContain(NO_CHILDREN);
  });

  it("disables rows while basics load", async () => {
    listBasics.mockReturnValue(new Promise(() => {}));
    await render(<BasicsSection household={household} people={familyOfFive} />);
    expect(rows().every((r) => r.disabled)).toBe(true);
    expect(text()).not.toContain("Not set up yet");
  });

  it("shows a failed load and retries", async () => {
    listBasics.mockRejectedValueOnce(new Error("x"));
    await render(<BasicsSection household={household} people={familyOfFive} />);
    expect(text()).toContain(LOAD_FAILED);
    expect(rows().every((r) => r.disabled)).toBe(true);
    const retry = [...host.querySelectorAll("button")].find((b) => b.textContent === "Try again")!;
    await act(async () => retry.click());
    expect(listBasics).toHaveBeenCalledTimes(2);
    expect(text()).not.toContain(LOAD_FAILED);
  });

  it("puts one allergy line per pick and allergy on that child's row only", async () => {
    const people: Person[] = familyOfFive.map((p) => (p.id === "daughter-4" ? { ...p, allergies: ["peanuts", "tree nuts"] } : p));
    const basics: Basic[] = [
      {
        id: "b1", slot: "lunch", personId: "daughter-4", days: ["mon", "tue", "wed", "thu", "fri"],
        picks: [snack("Trail mix"), snack("Granola bar")],
      },
    ];
    listBasics.mockResolvedValue(basics);
    await render(<BasicsSection household={household} people={people} />);
    const [, son, , dau4] = rows();
    const notes = [...dau4.parentElement!.querySelectorAll("[role='note']")].map((n) => n.textContent ?? "");
    expect(notes.some((n) => n.includes("Tree nut allergy: Daughter (4)"))).toBe(true);
    expect(notes.some((n) => n.includes("Peanut allergy: Daughter (4)"))).toBe(true);
    expect(notes).toHaveLength(4);
    expect(notes.join(" ")).not.toMatch(/recipe/i);
    expect(son.parentElement!.querySelectorAll("[role='note']")).toHaveLength(0);
  });
});

describe("PickFlagLines", () => {
  it("shows only the labels line when asked and there are no lines", async () => {
    await render(<PickFlagLines lines={[]} labelsLine />);
    expect(text()).toBe(LABELS_LINE);
  });
  it("renders nothing with no lines and no labels line", async () => {
    await render(<PickFlagLines lines={[]} />);
    expect(host.innerHTML).toBe("");
  });
});

describe("BasicsSection editor", () => {
  it("opens the editor for a tapped lunchbox", async () => {
    await render(<BasicsSection household={household} people={familyOfFive} />);
    await act(async () => rows()[1].click());
    expect(document.body.textContent).toContain("Son’s lunchbox");
    expect(document.body.querySelector("[role='group'][aria-label='Days']")).not.toBeNull();
    expect(document.body.querySelector("[aria-label='Mains']")).not.toBeNull();
  });
});


// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeekMeal } from "@/lib/db/rows";
import type { Person } from "@/lib/domain/types";
import { familyOfFive } from "@/lib/fixtures/household";
import { tacos } from "@/lib/fixtures/tacos";
import { mealFlags } from "@/lib/domain/flags";
import { tacosRow, wm } from "./leftover-fixtures";

vi.mock("@/lib/db/queries/verdicts", () => ({ listVerdicts: vi.fn(async () => []), saveVerdict: vi.fn() }));

import { LeftoverSheet } from "@/components/leftovers/LeftoverSheet";
import { NightPicker } from "@/components/leftovers/NightPicker";
import { MealSheet } from "@/components/MealSheet";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  const proto = HTMLDialogElement.prototype as unknown as { showModal: () => void; close: () => void };
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

const allergic: Person[] = familyOfFive.map((p) => (p.id === "daughter-4" ? { ...p, allergies: ["onion"] } : p));
const week: WeekMeal["day"][] = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const cook = wm("cook", "wed", tacosRow.id, { servings_override: 7.6 });
const left = wm("left", "fri", tacosRow.id, { servings_override: 0, leftover_of: "cook" });
const box = () => document.querySelector('[data-testid="allergy-box"]');
const buttons = () => [...document.querySelectorAll("button")].map((b) => b.textContent?.trim() ?? "");

describe("allergy warnings on leftovers", () => {
  it("the fixture meal matches the allergy", () => {
    expect(mealFlags(tacos, allergic).some((f) => f.kind === "allergy")).toBe(true);
  });

  it("the leftovers sheet shows the allergy box under the meal card, with no leave-out or swap", async () => {
    await act(async () => {
      root.render(
        <LeftoverSheet sb={{} as never} leftover={left} cook={cook} meal={tacosRow} photo={null} people={allergic}
          nights={[cook, left]} mealNames={{}} weekDays={week as never} busyDays={[]} onClose={() => {}} onChanged={async () => {}} />,
      );
    });
    expect(box()).not.toBeNull();
    expect(box()!.textContent).toContain("check every label");
    expect(buttons().some((b) => /Leave|Swap|Dismiss/.test(b))).toBe(false);
    // Under the meal card: it comes after the meal's name in the sheet.
    const name = [...document.querySelectorAll("p")].find((p) => p.textContent === tacosRow.name)!;
    expect(name.compareDocumentPosition(box()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("the leftovers sheet shows no box when nobody's allergy matches", async () => {
    await act(async () => {
      root.render(
        <LeftoverSheet sb={{} as never} leftover={left} cook={cook} meal={tacosRow} photo={null} people={familyOfFive}
          nights={[cook, left]} mealNames={{}} weekDays={week as never} busyDays={[]} onClose={() => {}} onChanged={async () => {}} />,
      );
    });
    expect(box()).toBeNull();
  });

  it("the cook double picker shows the same box, read-only, above its main button", async () => {
    await act(async () => {
      root.render(
        <NightPicker mode="cook" mealName={tacosRow.name} cookDay="wed" choices={[]} takenNames={{}} swapLine={null}
          initial={null} busy={false} error={null} showUsual={false} flags={mealFlags(tacos, allergic)} people={allergic}
          onConfirm={() => {}} onUsual={() => {}} onBack={() => {}} />,
      );
    });
    expect(box()).not.toBeNull();
    const main = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Cook double")!;
    expect(box()!.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(main.disabled).toBe(false); // no extra gate: the dinner is already planned
    expect(buttons().some((b) => /Leave|Swap|anyway/i.test(b))).toBe(false);
  });

  it("the picker shows no box without allergy flags", async () => {
    await act(async () => {
      root.render(
        <NightPicker mode="cook" mealName={tacosRow.name} cookDay="wed" choices={[]} takenNames={{}} swapLine={null}
          initial={null} busy={false} error={null} showUsual={false} flags={mealFlags(tacos, familyOfFive)} people={familyOfFive}
          onConfirm={() => {}} onUsual={() => {}} onBack={() => {}} />,
      );
    });
    expect(box()).toBeNull();
  });
});

describe("cook double with nobody in the household", () => {
  it("is off: twice nothing is nothing", async () => {
    const one = wm("cook", "wed", tacosRow.id);
    await act(async () => {
      root.render(
        <MealSheet sb={{} as never} householdId="h1" meal={tacosRow} weekMeal={one} day="wed" photo={null} people={[]}
          nights={[one]} mealNames={{}} weekDays={week as never} busyDays={[]} dinnerTime="18:00" onClose={() => {}} onChanged={async () => {}} />,
      );
    });
    const button = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Cook double")!;
    expect(button.disabled).toBe(true);
  });
});

/** A Supabase stand-in whose every call answers `res`. */
function answering(res: { data: unknown; error: { message: string } | null }) {
  const builder: unknown = new Proxy({}, {
    get: (_t, prop: string) => (prop === "then" ? (resolve: (v: unknown) => unknown) => resolve(res) : () => builder),
  });
  return { from: () => builder } as never;
}

describe("taking a leftovers night off when the write fails", () => {
  async function takeOff(sb: never) {
    const order: string[] = [];
    const onNotice = vi.fn((m: string) => order.push(`notice: ${m}`));
    const onChanged = vi.fn(async () => {
      order.push("reload");
    });
    const onClose = vi.fn(() => order.push("close"));
    await act(async () => {
      root.render(
        <LeftoverSheet sb={sb} leftover={left} cook={cook} meal={tacosRow} photo={null} people={familyOfFive}
          nights={[cook, left]} mealNames={{}} weekDays={week as never} busyDays={[]} onClose={onClose} onChanged={onChanged} onNotice={onNotice} />,
      );
    });
    const button = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Take off Friday")!;
    await act(async () => {
      button.click();
    });
    return order;
  }

  it("says so on the week before reloading, since the reload can take the sheet away", async () => {
    const order = await takeOff(answering({ data: null, error: { message: "boom" } }));
    expect(order).toEqual(["notice: We couldn’t change that. Try again.", "reload"]);
    // The sheet, if it is still there, says it too.
    expect(document.body.textContent).toContain("We couldn’t change that. Try again.");
  });

  it("says the dinner is gone when the cooking night changed no row, and closes", async () => {
    const order = await takeOff(answering({ data: [], error: null }));
    expect(order[0]).toMatch(/^notice: /);
    expect(order).toContain("close");
  });
});

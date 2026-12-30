// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Household, MealRow } from "@/lib/db/rows";
import type { Person } from "@/lib/domain/types";
import type { PlanShow } from "@/lib/use-up/actions";
import { USE_UP_COPY } from "@/lib/use-up/words";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

type Hook = import("@/components/use-up/useUseUp").UseUp;
let hook: Hook;
vi.mock("@/components/use-up/useUseUp", () => ({ useUseUp: () => hook }));

import { UseUpScreen } from "@/components/use-up/UseUpScreen";

const household = { id: "h1", slots: ["dinner"], week_start: "sun", time_zone: "America/Los_Angeles" } as unknown as Household;
const daughter: Person = { id: "p-d", name: "Daughter", age: 6, diet: "none", appetite: 0.6, dislikes: [], allergies: ["brie"] };
const row = (id: string, name: string, items: string[]): MealRow =>
  ({
    id, name, base_servings: 4, everyone_vegetarian: false, is_favorite: true, person_changes: null, veg_swap: null,
    times_planned: 2, photo_preview: null, photo_width: null,
    ingredients: items.map((canonical) => ({ canonical, display: canonical, qty: 1, unit: "", role: "produce" })),
  }) as unknown as MealRow;
const brieToast = row("mA", "Brie toast", ["brie", "zucchini"]);
const pizza = row("mB", "Zucchini pizza", ["zucchini"]);

function base(): Hook {
  return {
    state: "ready", rows: [], base: null, foods: ["zucchini", "brie"], recent: ["spinach"],
    dinners: [{ row: brieToast, used: ["zucchini", "brie"] }, { row: pizza, used: ["zucchini"] }],
    photos: {}, people: [daughter], verdicts: [], dinnerDates: [], today: "2026-12-01",
    open: [], busy: [], planned: [], canPlan: true,
  nextNight: "thu", everyNightPlanned: false, slot: "dinner", offline: false, live: true,
    add: vi.fn(async () => null), remove: vi.fn(async () => null),
    plan: vi.fn(async (): Promise<PlanShow> => ({ say: "Added Zucchini pizza to Thursday." })),
    retry: vi.fn(),
  };
}

let host: HTMLDivElement;
let root: Root;
const render = async () => {
  await act(async () => root.render(<UseUpScreen household={household} />));
};
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T & HTMLElement>(sel);
const all = (sel: string) => [...host.querySelectorAll<HTMLElement>(sel)];
const byLabel = (label: string) => q<HTMLButtonElement>(`[aria-label="${label}"]`);
const button = (text: string) => all("button").find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => {
  await act(async () => (el as HTMLElement).click());
};

beforeEach(() => {
  hook = base();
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
});

describe("UseUpScreen", () => {
  it("ends the screen with a margin, not padding: the screen fills the page, and its box stops above the home indicator", async () => {
    await render();
    const screen = q("section")!;
    expect(screen.className).toContain("flex-1");
    // Padding would be inside the box, so the stretched box would reach under the home indicator (the layout audit).
    expect(screen.className).not.toMatch(/\bpb-\[/);
    expect(screen.className).toContain("mb-[calc(var(--bk-safe-bottom)+32px)]");
  });

  it("shows the foods, the recent taps, the note and the dinners with their uses line", async () => {
    await render();
    expect(q("h1")?.textContent).toBe("Use it up");
    expect(q("section")?.getAttribute("data-live")).toBe("on");
    expect(byLabel("Remove zucchini")).not.toBeNull();
    expect(byLabel("Add spinach")).not.toBeNull();
    expect(host.textContent).toContain(USE_UP_COPY.haveNote);
    expect(all("[data-testid=use-up-dinner]")).toHaveLength(2);
    expect(all("[data-testid=use-up-uses]")[0].textContent).toBe("Uses 2: zucchini, brie");
    const search = all("a").find((a) => a.textContent?.includes("Search recipes with these"));
    expect(search?.getAttribute("href")).toBe("/week/add?day=thu&slot=dinner&q=zucchini%20brie");
  });

  it("an allergen dinner shows its flag line and its + names the allergy", async () => {
    await render();
    const first = all("[data-testid=use-up-dinner]")[0];
    expect(first.textContent).toMatch(/allergy/i);
    const plus = first.querySelector("button[aria-label^='Add Brie toast to Thursday']");
    expect(plus?.getAttribute("aria-label")).toMatch(/allergy/i);
  });

  it("+ on an allergen dinner warns first; Pick a different dinner writes nothing", async () => {
    hook.plan = vi.fn(async (): Promise<PlanShow> => ({ warn: { name: "Brie toast", flags: [], people: [daughter], key: "K1" } }));
    await render();
    await click(all("[data-testid=use-up-dinner]")[0].querySelector("button"));
    expect(hook.plan).toHaveBeenCalledTimes(1);
    expect(q("dialog[open]")).not.toBeNull();
    await click(button("Pick a different dinner"));
    expect(q("dialog[open]")).toBeNull();
    expect(hook.plan).toHaveBeenCalledTimes(1);
  });

  it("Add anyway sends the warning's key with the dinner it was shown for", async () => {
    const plan = vi
      .fn<(r: MealRow, k?: string) => Promise<PlanShow>>()
      .mockResolvedValueOnce({ warn: { name: "Brie toast", flags: [], people: [daughter], key: "K1" } })
      .mockResolvedValueOnce({ say: "Added Brie toast to Thursday." });
    hook.plan = plan;
    await render();
    await click(all("[data-testid=use-up-dinner]")[0].querySelector("button"));
    await click(button(USE_UP_COPY.anyway));
    expect(plan).toHaveBeenLastCalledWith(brieToast, "K1");
    expect(q("dialog[open]")).toBeNull();
    expect(host.textContent).toContain("Added Brie toast to Thursday.");
  });

  it("a warning that grew opens the sheet again", async () => {
    hook.plan = vi
      .fn<(r: MealRow, k?: string) => Promise<PlanShow>>()
      .mockResolvedValueOnce({ warn: { name: "Brie toast", flags: [], people: [daughter], key: "K1" } })
      .mockResolvedValueOnce({ warn: { name: "Brie toast", flags: [], people: [daughter], key: "K2" } });
    await render();
    await click(all("[data-testid=use-up-dinner]")[0].querySelector("button"));
    await click(button(USE_UP_COPY.anyway));
    expect(q("dialog[open]")).not.toBeNull();
  });

  it("a failed add reaches the person as the warning toast", async () => {
    hook.plan = vi.fn(async (): Promise<PlanShow> => ({ say: USE_UP_COPY.failed }));
    await render();
    await click(all("[data-testid=use-up-dinner]")[1].querySelector("button"));
    const toast = q("[data-testid=use-up-plan]");
    expect(toast?.textContent).toBe(USE_UP_COPY.failed);
    expect(toast?.querySelector("svg")?.getAttribute("class")).toContain("text-error");
  });

  it("the answer to + is the shared toast, pinned to the screen, so it is seen from any scroll position", async () => {
    hook.dinners = [...hook.dinners, ...["mC", "mD", "mE", "mF"].map((id) => ({ row: row(id, `Dinner ${id}`, ["zucchini"]), used: ["zucchini"] }))];
    hook.plan = vi.fn(async (r: MealRow): Promise<PlanShow> => ({ say: `Added ${r.name} to Thursday.` }));
    await render();
    // A tile in the third row.
    await click(all("[data-testid=use-up-dinner]")[4].querySelector("button"));
    const toast = q("[data-testid=use-up-plan]");
    expect(toast?.textContent).toBe("Added Dinner mE to Thursday.");
    expect(toast?.closest(".fixed")).not.toBeNull();
    // A good add reads as done, not as a warning.
    expect(toast?.querySelector("svg")?.getAttribute("class") ?? "").not.toContain("text-error");
    // Exactly one element carries the sentence: no inline line above the grid as well.
    expect(all("[role=status]").filter((s) => s.textContent === "Added Dinner mE to Thursday.")).toHaveLength(1);
  });

  it("a sentence that is not a good add is the warning toast", async () => {
    hook.plan = vi.fn(async (): Promise<PlanShow> => ({ say: "Thursday was just taken. Try again." }));
    await render();
    await click(all("[data-testid=use-up-dinner]")[1].querySelector("button"));
    const toast = q("[data-testid=use-up-plan]");
    expect(toast?.textContent).toBe("Thursday was just taken. Try again.");
    expect(toast?.querySelector("svg")?.getAttribute("class")).toContain("text-error");
  });

  it("the same answer twice stays up for its full time after the second tap", async () => {
    vi.useFakeTimers();
    try {
      hook.plan = vi.fn(async (): Promise<PlanShow> => ({ say: USE_UP_COPY.failed }));
      await render();
      const plus = all("[data-testid=use-up-dinner]")[1].querySelector("button");
      await click(plus);
      await act(async () => vi.advanceTimersByTime(3000));
      await click(plus);
      await act(async () => vi.advanceTimersByTime(2000));
      expect(q("[data-testid=use-up-plan]")?.textContent).toBe(USE_UP_COPY.failed);
      await act(async () => vi.advanceTimersByTime(2500));
      expect(q("[data-testid=use-up-plan]")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a failed food change reaches the person, in the error colour", async () => {
    hook.remove = vi.fn(async () => USE_UP_COPY.failed);
    await render();
    await click(byLabel("Remove zucchini"));
    const line = all("[role=status]").find((s) => s.textContent === USE_UP_COPY.failed);
    expect(line?.className).toContain("text-error");
  });

  it("Add sends what was typed and empties the box once it is in", async () => {
    await render();
    const input = q<HTMLInputElement>("input")!;
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      set.call(input, "Spinach");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(button("Add"));
    expect(hook.add).toHaveBeenCalledWith("Spinach");
    expect(input.value).toBe("");
  });

  it("at 12 foods: the box, Add and the recent taps are off, and every × stays on", async () => {
    hook.foods = Array.from({ length: 12 }, (_, i) => `food ${"abcdefghijkl"[i]}`);
    await render();
    expect(q<HTMLInputElement>("input")!.disabled).toBe(true);
    expect(button("Add")!.disabled).toBe(true);
    expect(byLabel("Add spinach")!.disabled).toBe(true);
    for (const f of hook.foods) expect(byLabel(`Remove ${f}`)!.disabled).toBe(false);
    expect(host.textContent).toContain(USE_UP_COPY.full);
  });

  it("offline: every control is off and the line says why", async () => {
    hook.offline = true;
    await render();
    expect(q<HTMLInputElement>("input")!.disabled).toBe(true);
    expect(button("Add")!.disabled).toBe(true);
    expect(byLabel("Remove zucchini")!.disabled).toBe(true);
    expect(byLabel("Add spinach")!.disabled).toBe(true);
    for (const d of all("[data-testid=use-up-dinner]")) expect(d.querySelector("button")!.disabled).toBe(true);
    expect(host.textContent).toContain(USE_UP_COPY.offline);
  });

  it("opened offline: the cached foods, no recent taps and no dinners", async () => {
    hook = { ...base(), state: "offline-cached", offline: true, dinners: [] };
    await render();
    expect(byLabel("Remove zucchini")).not.toBeNull();
    expect(byLabel("Add spinach")).toBeNull();
    expect(host.textContent).not.toContain(USE_UP_COPY.recent);
    expect(all("[data-testid=use-up-dinner]")).toHaveLength(0);
  });

  it("no foods: the empty sentence and no dinners section", async () => {
    hook.foods = [];
    hook.dinners = [];
    await render();
    expect(host.textContent).toContain(USE_UP_COPY.empty);
    expect(host.textContent).not.toContain(USE_UP_COPY.dinners);
  });

  it("no dinner uses them → the none line", async () => {
    hook.dinners = [];
    await render();
    expect(host.textContent).toContain("None of your saved dinners use zucchini or brie.");
  });

  it("no open night: the line, the + off and no Search", async () => {
    hook.nextNight = null;
    hook.everyNightPlanned = true;
    await render();
    expect(host.textContent).toContain(USE_UP_COPY.fullWeek);
    expect(all("a").some((a) => a.textContent?.includes(USE_UP_COPY.search))).toBe(false);
    const plus = all("[data-testid=use-up-dinner]")[1].querySelector("button")!;
    expect(plus.getAttribute("aria-label")).toBe("Add Zucchini pizza");
    expect(plus.disabled).toBe(true);
  });

  it("loading and failed", async () => {
    hook.state = "loading";
    await render();
    expect(host.textContent).toContain("Loading Use it up");
    hook = { ...base(), state: "failed" };
    await render();
    expect(host.textContent).toContain(USE_UP_COPY.loadFailed);
    await click(button("Try again"));
    expect(hook.retry).toHaveBeenCalled();
  });
});

describe("components/use-up stays off the list's network", () => {
  it("imports nothing from Kroger, the list's estimates or matches, and only the ListInputs type from useWeekList", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const dir = "components/use-up";
    for (const f of readdirSync(dir)) {
      const src = readFileSync(`${dir}/${f}`, "utf8");
      expect(src).not.toMatch(/lib\/kroger|lib\/list\/estimates-client|lib\/list\/matches-client/);
      for (const line of src.split("\n").filter((l) => l.includes("lib/useWeekList"))) expect(line).toMatch(/^import type \{ ListInputs \}/);
    }
  });
});

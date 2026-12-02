// @vitest-environment jsdom
import { act, useState, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AddStepsSheet } from "@/components/cook/AddStepsSheet";
import type { CookSnapshot } from "@/lib/cook/store";
import { loadDraft, saveDraft } from "@/lib/drafts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const db = vi.hoisted(() => ({ setMealSteps: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("@/lib/db/queries/meals", () => ({ setMealSteps: db.setMealSteps }));

const M = "meal-1";
const KEY = `cook-steps:${M}`;
const SAVED = ["Boil the noodles.", "Toss with the sauce."];
const snap: CookSnapshot = {
  v: 1,
  mealId: M,
  meal: { id: M, name: "Noodles", baseServings: 4, ingredients: [], vegSwap: null, everyoneVegetarian: true, isFavorite: false },
  steps: SAVED,
  totalMinutes: null,
  sourceUrl: null,
  sourceName: null,
  people: [],
  servingsOverride: null,
  needsFacts: false,
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  localStorage.clear();
  db.setMealSteps.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.spyOn(performance, "now").mockReturnValue(1000);
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", { configurable: true, get: () => 400 });
  const proto = HTMLDialogElement.prototype as unknown as { showModal: () => void; close: () => void };
  proto.showModal = function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  };
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight;
});

/** Opens and closes the sheet the way the cook screen does. */
function Harness({ was }: { was: string[] | null }): ReactElement {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" data-testid="open" onClick={() => setOpen(true)} />
      {open && <AddStepsSheet snap={snap} was={was} onClose={() => setOpen(false)} onSaved={() => {}} />}
    </>
  );
}

const area = () => host.querySelector("textarea");
function type(value: string) {
  const el = area()!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}
async function closeWithX() {
  act(() => host.querySelector<HTMLButtonElement>("button[aria-label=Close]")!.click());
  await settle();
}
const reopen = () => act(() => host.querySelector<HTMLButtonElement>("[data-testid=open]")!.click());

describe("Change the steps", () => {
  it("opens on the saved steps, never on a leftover draft", () => {
    saveDraft(KEY, "Something pasted by mistake");
    act(() => root.render(<Harness was={SAVED} />));
    expect(host.querySelector("h2")?.textContent).toBe("Change the steps");
    expect(area()!.value).toBe(SAVED.join("\n"));
  });

  it("closing with ✕ throws the edit away: the next open shows the saved steps", async () => {
    act(() => root.render(<Harness was={SAVED} />));
    type("oops");
    expect(loadDraft<string>(KEY)).toBe("oops");
    await closeWithX();
    expect(area()).toBeNull();
    expect(loadDraft<string>(KEY)).toBeNull();
    reopen();
    expect(area()!.value).toBe(SAVED.join("\n"));
  });

  it("closing by the back button (the dialog's own close) throws the edit away too", async () => {
    act(() => root.render(<Harness was={SAVED} />));
    type("oops");
    act(() => host.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true })));
    act(() => host.querySelector<HTMLDialogElement>("dialog")!.close());
    await settle();
    expect(area()).toBeNull();
    expect(loadDraft<string>(KEY)).toBeNull();
  });

  it("still saves against the steps it was opened on (compare-and-set unchanged)", async () => {
    db.setMealSteps.mockResolvedValue(["One.", "Two."]);
    act(() => root.render(<Harness was={SAVED} />));
    type("One.\nTwo.");
    const save = [...host.querySelectorAll("button")].find((b) => b.textContent === "Save steps")!;
    await act(async () => save.click());
    expect(db.setMealSteps).toHaveBeenCalledWith({}, M, ["One.", "Two."], SAVED);
    expect(loadDraft<string>(KEY)).toBeNull();
  });
});

describe("offline", () => {
  it("says to keep the sheet open and Save once back, and cannot save", () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    act(() => root.render(<Harness was={SAVED} />));
    expect(host.textContent).toContain("You’re offline. Keep this open and Save once you’re back.");
    const save = [...host.querySelectorAll("button")].find((b) => b.textContent === "Save steps")!;
    expect(save.disabled).toBe(true);
  });
});

describe("Add the steps", () => {
  it("keeps the draft while the sheet is open, so a reload brings it back", () => {
    act(() => root.render(<Harness was={null} />));
    type("Boil.\nServe.");
    expect(loadDraft<string>(KEY)).toBe("Boil.\nServe.");
    // A reload: the page goes away without closing the sheet, then opens it again.
    act(() => root.unmount());
    root = createRoot(host);
    act(() => root.render(<Harness was={null} />));
    expect(host.querySelector("h2")?.textContent).toBe("Add the steps");
    expect(area()!.value).toBe("Boil.\nServe.");
  });

  it("closing with ✕ throws the draft away", async () => {
    act(() => root.render(<Harness was={null} />));
    type("Boil.");
    await closeWithX();
    expect(loadDraft<string>(KEY)).toBeNull();
    reopen();
    expect(area()!.value).toBe("");
  });
});

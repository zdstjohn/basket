// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setCategoryStore = vi.fn(async (_sb: unknown, _id: string, current: Record<string, unknown>, roles: string[], store: string) => ({
  ...current,
  ...Object.fromEntries(roles.map((r) => [r, store])),
}));
vi.mock("@/lib/db/client", () => ({ createBrowserClient: () => ({}) }));
vi.mock("@/lib/db/queries/list", () => ({ setCategoryStore: (...a: Parameters<typeof setCategoryStore>) => setCategoryStore(...a) }));
vi.mock("@/lib/db/queries/household", () => ({ updateHousehold: vi.fn(async () => {}) }));

import { ListSheet } from "@/components/ListSheet";
import { StoresSection } from "@/components/household/StoresSection";
import { StoreSetupProvider } from "@/components/StoreSetup";
import type { Household } from "@/lib/db/rows";
import type { ListItem } from "@/lib/domain/list";
import { krogerStore } from "@/lib/kroger/banner";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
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
  delete (HTMLElement.prototype as { offsetHeight?: number }).offsetHeight;
});

const kroger = krogerStore("QFC - Tacoma", ["FRED"]);
const household = (category_store: Record<string, unknown>) =>
  ({ id: "h1", category_store, prefer_organic: false }) as unknown as Household;
const render = (el: ReactElement, safeway: boolean) =>
  act(() => root.render(<StoreSetupProvider cartChains={["FRED"]} safeway={safeway}>{el}</StoreSetupProvider>));
const text = () => document.body.textContent ?? "";
const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label^="${label},"]`)!;

describe("StoresSection with Safeway", () => {
  it("switch off: a category saved at Safeway shows the Kroger store, and the word Safeway is nowhere", () => {
    render(<StoresSection chosen connected={false} startOpen={false} household={household({ produce: "safeway" })} kroger={kroger} >{null}</StoresSection>, false);
    expect(button("Produce").getAttribute("aria-label")).toBe("Produce, QFC");
    act(() => button("Produce").click());
    expect(text()).not.toContain("Safeway");
  });

  it("switch off: choosing a store for another kind keeps the saved Safeway in place", async () => {
    render(<StoresSection chosen connected={false} startOpen={false} household={household({ produce: "safeway" })} kroger={kroger} >{null}</StoresSection>, false);
    act(() => button("Dairy and eggs").click());
    const costco = [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].find((i) => i.value === "costco")!;
    await act(async () => costco.click());
    expect(setCategoryStore).toHaveBeenCalledTimes(1);
    const [, , current, roles, store] = setCategoryStore.mock.calls[0];
    expect(current).toEqual({ produce: "safeway" });
    expect(roles).toEqual(["dairy"]);
    expect(store).toBe("costco");
  });

  it("switch on: Safeway is a choice and a category saved there shows it", () => {
    render(<StoresSection chosen connected={false} startOpen={false} household={household({ produce: "safeway" })} kroger={kroger} >{null}</StoresSection>, true);
    expect(button("Produce").getAttribute("aria-label")).toBe("Produce, Safeway");
    act(() => button("Dairy and eggs").click());
    const values = [...document.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((i) => i.value);
    expect(values).toEqual(["fred_meyer", "costco", "amazon", "safeway"]);
  });
});

describe("ListSheet with Safeway", () => {
  const item: ListItem = {
    key: "milk", canonical: "milk", qty: { amount: 1, kind: "count", base: "each" }, parts: [{ amount: 1, kind: "count", base: "each" }],
    role: "dairy", store: "fred_meyer", estimateCents: 399, haveIt: false, alwaysHave: false, outsideBudget: false, sources: [],
  };
  const noop = () => {};
  const sheet = (over: Partial<ListItem> = {}) => (
    <ListSheet item={{ ...item, ...over }} kroger={kroger} onClose={noop} onHave={noop} onMove={noop} onPrice={async () => {}} onBudget={noop} />
  );

  it("switch on: offers Move to Safeway", () => {
    render(sheet(), true);
    act(() => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Move to another store"))!.click());
    expect(text()).toContain("Safeway");
  });

  it("switch off: never says Safeway", () => {
    render(sheet(), false);
    expect(text()).not.toContain("Safeway");
  });

  it("a Safeway row keeps Set price and Leave out of budget", () => {
    render(sheet({ store: "safeway" }), true);
    expect(text()).toContain("Set price");
    expect(text()).toContain("Leave out of budget");
    act(() => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Move to another store"))!.click());
    expect(text()).toContain("QFC");
  });
});

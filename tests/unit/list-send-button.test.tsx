// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListItem } from "@/lib/domain/list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ href, children, className, "aria-label": label }: { href: string; children?: ReactNode; className?: string; "aria-label"?: string }) => (
    <a href={href} className={className} aria-label={label}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/list", useRouter: () => ({ replace: () => {} }) }));
vi.mock("@/components/useOfflineShell", () => ({ useOfflineShell: () => false }));

vi.mock("@/lib/useWeekList", () => {
  const item: ListItem = {
    key: "milk",
    canonical: "milk",
    qty: { kind: "count", amount: 1 } as ListItem["qty"],
    parts: [{ kind: "count", amount: 1 }] as ListItem["parts"],
    role: "dairy",
    store: "fred_meyer",
    estimateCents: 400,
    haveIt: false,
    alwaysHave: false,
    outsideBudget: false,
    sources: [],
  } as ListItem;
  const candidate = { upc: "0001111041700", name: "Milk 1 gal" };
  const list = {
    items: [item],
    totals: {
      totalCents: 400,
      missingEstimates: 0,
      byStore: { fred_meyer: { cents: 400, count: 1 }, amazon: { cents: 0, count: 0 }, costco: { cents: 0, count: 0 } },
    },
    loading: false,
    offline: false,
    refusals: 0,
    error: false,
    live: false,
    checked: new Set<string>(),
    priceSource: {},
    priceDetail: {},
    products: { milk: { pick: { candidate, count: 1, unitCents: 400, totalCents: 400, onSale: false, approx: false }, options: [], cheapestUpc: null, usualMissing: false } },
    productMode: true,
    stalePrices: false,
    choices: [],
    update: vi.fn(async () => {}),
    updateMany: vi.fn(async () => {}),
    needIt: vi.fn(async () => {}),
    reload: vi.fn(),
  };
  return {
    useWeekList: () => list,
    useWeekId: () => ({ id: "w1", failed: false, retry: () => {} }),
    listView: () => "list",
  };
});

import { ListScreen } from "@/components/ListScreen";
import { StoreSetupProvider } from "@/components/StoreSetup";

let host: HTMLDivElement;
let root: Root;
const qfc = { id: "h", budget_cents: 10000, cushion_cents: 0, kroger_location_name: "QFC - Tacoma Proctor" } as never;
const fred = { id: "h", budget_cents: 10000, cushion_cents: 0, kroger_location_name: "Fred Meyer - Tacoma-Sprague" } as never;
const bar = () => host.querySelector("[data-testid=list-bar]")?.textContent ?? "";
const show = (household: never, cartChains: ("FRED" | "QFC")[]) =>
  act(() =>
    root.render(
      <StoreSetupProvider cartChains={cartChains} safeway={false}>
        <ListScreen household={household} />
      </StoreSetupProvider>,
    ),
  );

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the list's cart send", () => {
  it("a QFC household whose cart chains are FRED gets no send button, and the fixed line", () => {
    show(qfc, ["FRED"]);
    expect(bar()).not.toContain("Review and send");
    expect(host.querySelector('a[href="/list/review"]')).toBeNull();
    const line = [...host.querySelectorAll("p")].find((p) => p.textContent?.startsWith("Basket can’t send"));
    expect(line?.textContent).toBe("Basket can’t send to a QFC cart yet. Shop this list in the QFC app or at the store.");
    expect(line?.className).toContain("text-small");
    expect(line?.className).toContain("text-ink-soft");
    expect(line?.className).not.toContain("accent");
  });

  it("once QFC is a cart chain it shows Review and send to QFC", () => {
    show(qfc, ["FRED", "QFC"]);
    expect(host.querySelector('a[href="/list/review"]')?.getAttribute("aria-label")).toBe("Review and send to QFC");
    expect(bar()).toContain("Basket never places an order.");
    expect(bar()).not.toContain("can’t send");
  });

  it("a Fred Meyer household keeps Review and send to Fred Meyer", () => {
    show(fred, ["FRED"]);
    expect(host.querySelector('a[href="/list/review"]')?.getAttribute("aria-label")).toBe("Review and send to Fred Meyer");
    expect(bar()).toContain("Basket never places an order.");
    expect(bar()).not.toContain("can’t send");
  });
});

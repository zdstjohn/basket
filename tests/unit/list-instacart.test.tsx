// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListItem } from "@/lib/domain/list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const replace = vi.fn();
vi.mock("next/link", () => ({
  default: ({ href, children, className }: { href: string; children?: ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/list", useRouter: () => ({ replace }) }));
vi.mock("@/components/useOfflineShell", () => ({ useOfflineShell: () => false }));

vi.mock("@/lib/useWeekList", () => {
  const mk = (key: string, store: ListItem["store"]): ListItem => ({
    key,
    canonical: key,
    qty: { kind: "count", amount: 1, base: "each" },
    parts: [{ kind: "count", amount: 1, base: "each" }],
    role: "produce",
    store,
    estimateCents: 300,
    haveIt: false,
    alwaysHave: false,
    outsideBudget: false,
    sources: [],
  });
  const list = {
    items: [mk("milk", "fred_meyer"), mk("kale", "safeway")],
    totals: {
      totalCents: 600,
      missingEstimates: 0,
      byStore: {
        fred_meyer: { cents: 300, count: 1 },
        amazon: { cents: 0, count: 0 },
        costco: { cents: 0, count: 0 },
        safeway: { cents: 300, count: 1 },
      },
    },
    loading: false,
    offline: false,
    refusals: 0,
    error: false,
    live: false,
    checked: new Set<string>(),
    priceSource: {},
    priceDetail: {},
    products: {},
    productMode: false,
    stalePrices: false,
    choices: [],
    safewayCounted: 1,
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

const BUSY = "Instacart is busy. Try again in a minute.";
const household = { id: "h", budget_cents: 10000, cushion_cents: 0, kroger_location_name: "Fred Meyer - Tacoma-Sprague" } as never;

let host: HTMLDivElement;
let root: Root;
const show = (safeway: boolean, props: { initialStore?: string; ic?: string }) =>
  act(() =>
    root.render(
      <StoreSetupProvider cartChains={["FRED"]} safeway={safeway}>
        <ListScreen household={household} {...props} />
      </StoreSetupProvider>,
    ),
  );
const count = (text: string) => host.textContent!.split(text).length - 1;

beforeEach(() => {
  replace.mockReset();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("ListScreen and Instacart", () => {
  it("shows the ic message once and clears it from the address", () => {
    show(true, { initialStore: "safeway", ic: "busy" });
    expect(count(BUSY)).toBe(1);
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith("/list?store=safeway");
    // The page comes back without ic: the message is not said a second time and the address is not touched again.
    show(true, { initialStore: "safeway" });
    expect(count(BUSY)).toBe(1);
    expect(replace).toHaveBeenCalledTimes(1);
  });

  it("says a key that is pending or not approved is not ready, and does not say to try again", () => {
    show(true, { initialStore: "safeway", ic: "not_authorized" });
    expect(count("Instacart isn’t ready for Basket yet.")).toBe(1);
    expect(count("Try again in a minute")).toBe(0);
  });

  it("says a too-soon second tap was not answered in time, not that Instacart is busy", () => {
    show(true, { initialStore: "safeway", ic: "slow" });
    expect(count("Instacart didn’t answer in time. Try again in a moment.")).toBe(1);
    expect(count(BUSY)).toBe(0);
  });

  it("opens on the Safeway tab and shows the Instacart button there", () => {
    show(true, { initialStore: "safeway" });
    expect(host.querySelector('[aria-selected="true"]')?.textContent).toContain("Safeway");
    expect(host.querySelector('form[action="/api/instacart/list"]')).not.toBeNull();
  });

  it("does not show the Instacart button on another tab", () => {
    show(true, {});
    expect(host.querySelector('form[action="/api/instacart/list"]')).toBeNull();
  });

  it("without Instacart: no Safeway tab, no button, no message", () => {
    show(false, { initialStore: "safeway", ic: "busy" });
    expect(host.querySelector('form[action="/api/instacart/list"]')).toBeNull();
    expect(host.textContent).not.toContain("Shop on Instacart");
    expect(host.textContent).not.toContain(BUSY);
    expect([...host.querySelectorAll('[role="tab"]')].some((t) => t.textContent?.includes("Safeway"))).toBe(false);
    expect(replace).not.toHaveBeenCalled();
  });

  it("ignores an unknown ic", () => {
    show(true, { initialStore: "safeway", ic: "<script>" });
    expect(host.textContent).not.toContain("<script>");
  });
});

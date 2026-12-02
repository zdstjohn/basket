// @vitest-environment jsdom
import { act, type ReactElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Household } from "@/lib/db/rows";
import { saleOf, type Sale, type StoreRow } from "@/lib/domain/sales";
import type { SalesView } from "@/lib/sales/view";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children?: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

let view: SalesView;
vi.mock("@/components/sales/useStoreSales", () => ({
  useStoreSales: () => ({ ...view, reload: () => {} }),
}));

const { SalesLine } = await import("@/components/sales/SalesLine");

let upc = 3000000000000;
function sale(food: string, o: Partial<StoreRow> = {}): Sale {
  const row: StoreRow = {
    food,
    upc: String(upc++),
    name: food,
    sizeText: "1 lb",
    size: { amount: 453.59237, kind: "mass", base: "g" },
    soldBy: "UNIT",
    regularCents: 399,
    promoCents: 299,
    seenOn: "2026-12-02",
    history: [399, 399, 399, 399],
    ...o,
  };
  const s = saleOf(row);
  if (!s) throw new Error(`not a sale: ${food}`);
  return s;
}

const ready = (sales: Sale[], o: Partial<SalesView> = {}): SalesView => ({
  state: "ready",
  sales,
  rows: sales.map((s) => s.row),
  checkedOn: "2026-12-02",
  current: true,
  thin: false,
  offline: false,
  ...o,
});
const empty = (state: SalesView["state"]): SalesView => ({
  state, sales: [], rows: [], checkedOn: null, current: false, thin: false, offline: false,
});

const household = { id: "h1", kroger_location_id: "70100112" } as unknown as Household;

let host: HTMLDivElement;
let root: Root;
const render = (el: ReactElement) => act(() => root.render(el));

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** Garlic at 20¢ off: a real sale, but under a headline's 50¢. */
const garlic = (): Sale => sale("garlic", { regularCents: 79, promoCents: 59, history: [79, 79, 79, 79] });

const ELEVEN = [
  "chicken thighs", "ground beef", "salmon", "shrimp", "tofu", "carrots", "broccoli", "spinach", "potatoes", "milk", "bread",
];

describe("SalesLine", () => {
  it("ready, current and 11 headline sales: names two, counts the rest, links to the sales", () => {
    view = ready(ELEVEN.map((f) => sale(f)));
    render(<SalesLine household={household} people={null} />);
    const line = host.querySelector('[data-testid="sales-line"]')!;
    expect(line).not.toBeNull();
    expect(line.className).toContain("min-h-11");
    expect(line.textContent).toContain("On sale at Fred Meyer: chicken thighs, ground beef and 9 more");
    const link = line.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("/week/sales");
    expect(link.getAttribute("aria-label")).toBe("See what’s on sale");
    expect(link.textContent).toBe("See");
    expect(link.className).toContain("min-h-11");
    expect(link.className).not.toContain("accent");
  });

  it("names only headline sales of the household's kind", () => {
    const miss = { ...sale("salmon"), kindMiss: true };
    view = ready([garlic(), miss, sale("tofu", { regularCents: 120, promoCents: 99, history: [120, 120, 120, 120] }), sale("carrots")]);
    render(<SalesLine household={household} people={null} />);
    expect(host.querySelector('[data-testid="sales-line"]')!.textContent).toContain("On sale at Fred Meyer: carrots");
    expect(host.textContent).not.toMatch(/salmon|garlic|tofu/);
  });

  it("not current: nothing", () => {
    view = ready(ELEVEN.map((f) => sale(f)), { current: false });
    render(<SalesLine household={household} people={null} />);
    expect(host.innerHTML).toBe("");
  });

  it("only garlic and olive oil on sale: nothing", () => {
    view = ready([garlic(), sale("olive oil", { regularCents: 999, promoCents: 699, history: [999, 999, 999, 999] })]);
    render(<SalesLine household={household} people={null} />);
    expect(host.innerHTML).toBe("");
  });

  it.each(["none_yet", "nothing", "error", "no_store", "loading"] as const)("%s: nothing", (state) => {
    view = empty(state);
    render(<SalesLine household={household} people={null} />);
    expect(host.innerHTML).toBe("");
  });
});

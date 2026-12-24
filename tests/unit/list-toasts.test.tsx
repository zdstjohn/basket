// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListItem } from "@/lib/domain/list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children?: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), usePathname: () => "/list", useRouter: () => ({ replace: () => {} }) }));
vi.mock("@/components/useOfflineShell", () => ({ useOfflineShell: () => false }));

const { item, needIt } = vi.hoisted(() => {
  const item = (key: string, over: Partial<ListItem> = {}): ListItem => ({
    key,
    canonical: key,
    qty: { kind: "count", amount: 1 } as ListItem["qty"],
    parts: [{ kind: "count", amount: 1 }] as ListItem["parts"],
    role: "produce",
    store: "fred_meyer",
    estimateCents: 100,
    haveIt: false,
    alwaysHave: false,
    outsideBudget: false,
    sources: [],
    ...over,
  });
  return { item, needIt: vi.fn<(i: ListItem) => Promise<void>>() };
});
vi.mock("@/lib/useWeekList", () => {
  const items = [item("onion"), item("zucchini", { haveIt: true, usingUp: ["zucchini"] })];
  const list = {
    items,
    totals: {
      totalCents: 100,
      missingEstimates: 0,
      byStore: {
        fred_meyer: { cents: 100, count: 1 },
        amazon: { cents: 0, count: 0 },
        costco: { cents: 0, count: 0 },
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
    update: vi.fn(async () => {}),
    updateMany: vi.fn(async () => {}),
    needIt: (i: ListItem) => needIt(i),
    reload: vi.fn(),
  };
  return {
    useWeekList: () => list,
    useWeekId: () => ({ id: "w1", failed: false, retry: () => {} }),
    listView: () => "list",
  };
});

import { ListScreen } from "@/components/ListScreen";

let host: HTMLDivElement;
let root: Root;
const household = { id: "h", budget_cents: 10000, cushion_cents: 0 } as never;
const q = (sel: string) => host.querySelector<HTMLElement>(sel);
const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text);
const click = async (el: Element | null | undefined) => {
  await act(async () => (el as HTMLElement).click());
};
const checkOffAll = () => click([...host.querySelectorAll("button")].find((b) => b.textContent?.startsWith("Check off all")));
const needItOnZucchini = async () => {
  await click([...host.querySelectorAll("li button")].find((b) => /zucchini/i.test(b.textContent ?? "")));
  await click(button("I need it"));
};

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  needIt.mockReset();
  needIt.mockResolvedValue();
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

describe("ListScreen toasts: the newest wins", () => {
  it("I need it after Check off all: the use-up toast replaces the Undo toast, never covers it", async () => {
    act(() => root.render(<ListScreen household={household} />));
    await checkOffAll();
    expect(q("[data-testid=check-all-undo]")).not.toBeNull();
    await needItOnZucchini();
    expect(needIt).toHaveBeenCalledTimes(1);
    expect(q("[data-testid=use-up-back]")?.textContent).toBe("Zucchini is back on the list and off Use it up.");
    expect(q("[data-testid=check-all-undo]")).toBeNull();
  });

  it("Check off all after I need it: the Undo toast replaces the use-up toast", async () => {
    act(() => root.render(<ListScreen household={household} />));
    await needItOnZucchini();
    expect(q("[data-testid=use-up-back]")).not.toBeNull();
    await checkOffAll();
    expect(q("[data-testid=check-all-undo]")).not.toBeNull();
    expect(q("[data-testid=use-up-back]")).toBeNull();
  });
});

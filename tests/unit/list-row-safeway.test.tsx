// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ListRow } from "@/components/ListRow";
import type { PriceSource } from "@/lib/list/prices";
import type { ListItem } from "@/lib/domain/list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const item: ListItem = {
  key: "avocado", canonical: "avocado", qty: { amount: 2, kind: "count", base: "each" }, parts: [{ amount: 2, kind: "count", base: "each" }],
  role: "produce", store: "safeway", estimateCents: 300, haveIt: false, alwaysHave: false, outsideBudget: false, sources: [],
};
const noop = () => {};
const row = (source: PriceSource | undefined, productMode = false, over: Partial<ListItem> = {}) =>
  act(() =>
    root.render(
      <ul>
        <ListRow item={{ ...item, ...over }} checked={false} source={source} productMode={productMode} storeName="Fred Meyer" onToggle={noop} onOpen={noop} />
      </ul>,
    ),
  );

describe("ListRow for a Safeway row", () => {
  it("an AI price reads as an estimate, in the estimate tone, even with a Fred Meyer store chosen", () => {
    for (const productMode of [false, true]) {
      row("ai", productMode);
      const word = [...host.querySelectorAll("span")].find((s) => s.textContent === "estimate");
      expect(word?.className).toContain("text-estimate");
      expect(host.querySelector('[data-testid="row-total"]')?.textContent).toBe("$3.00");
      expect(host.textContent).not.toContain("Safeway price");
      expect(host.textContent).not.toContain("Search");
    }
  });

  it("a typed price reads as your price", () => {
    row("user");
    expect(host.textContent).toContain("your price");
    expect(host.textContent).not.toContain("estimate");
  });

  it("no price yet says so", () => {
    row(undefined, false, { estimateCents: null });
    expect(host.querySelector('[data-testid="row-total"]')?.textContent).toBe("no price");
  });
});

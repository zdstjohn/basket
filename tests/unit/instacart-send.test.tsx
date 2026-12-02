// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { InstacartSend } from "@/components/InstacartSend";
import type { ListItem } from "@/lib/domain/list";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ABOVE = "You’ll pick Safeway and pay in Instacart. Basket doesn’t see your order. Instacart’s prices and fees are its own. Instacart prices often run higher than in the store.";
const AFTER = "Opened Instacart. Pick Safeway there, then check your cart before you pay.";

const item = (canonical: string, extra: Partial<ListItem> = {}): ListItem => ({
  key: canonical,
  canonical,
  qty: { amount: 907.18474, kind: "mass", base: "g" },
  parts: [{ amount: 907.18474, kind: "mass", base: "g" }],
  role: "produce",
  store: "safeway",
  estimateCents: 300,
  haveIt: false,
  alwaysHave: false,
  outsideBudget: false,
  sources: ["Tacos"],
  usingUp: ["rice"],
  ...extra,
});

let host: HTMLDivElement;
let root: Root;
const show = (items: ListItem[], checked: ReadonlySet<string> = new Set()) =>
  act(() => root.render(<InstacartSend items={items} checked={checked} />));
const form = () => host.querySelector("form")!;
const button = () => host.querySelector("button")!;
const sent = () => JSON.parse((host.querySelector('input[name="items"]') as HTMLInputElement).value) as unknown[];

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("InstacartSend", () => {
  it("is a form that posts to the route in a new tab", () => {
    show([item("eggs")]);
    expect(form().getAttribute("method")).toBe("post");
    expect(form().getAttribute("action")).toBe("/api/instacart/list");
    expect(form().getAttribute("target")).toBe("_blank");
    expect(form().getAttribute("rel")).toBe("noopener");
    expect(button().textContent).toBe("Shop on Instacart");
    expect(button().getAttribute("type")).toBe("submit");
  });

  it("shows the 22 px logo, decorative", () => {
    show([item("eggs")]);
    const img = button().querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/instacart/logo.svg");
    expect(img.getAttribute("width")).toBe("22");
    expect(img.getAttribute("height")).toBe("22");
    expect(img.getAttribute("alt")).toBe("");
  });

  it("uses Instacart's dark CTA tokens", () => {
    show([item("eggs")]);
    const cls = button().className.split(/\s+/);
    for (const c of ["bg-instacart-kale", "text-instacart-cashew", "rounded-instacart", "h-[var(--bk-instacart-h)]", "px-[var(--bk-instacart-px)]"]) {
      expect(cls).toContain(c);
    }
  });

  it("says the Safeway line above the button, then the after-tap line once sent", () => {
    show([item("eggs")]);
    expect(host.textContent).toContain(ABOVE);
    expect(host.textContent).not.toContain(AFTER);
    act(() => {
      form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(host.querySelector('[role="status"]')!.textContent).toBe(AFTER);
  });

  it("is disabled with nothing to send", () => {
    show([item("eggs", { haveIt: true })]);
    expect(button().disabled).toBe(true);
    show([]);
    expect(button().disabled).toBe(true);
  });

  it("sends only rows not ticked, not have-it and not always-have, as canonical, text and qty", () => {
    show(
      [
        item("eggs", { qty: { amount: 12, kind: "count", base: "each" }, parts: [{ amount: 12, kind: "count", base: "each" }] }),
        item("milk", { haveIt: true }),
        item("salt", { alwaysHave: true }),
        item("rice"),
        item("chicken"),
      ],
      new Set(["rice"]),
    );
    expect(sent()).toEqual([
      { canonical: "eggs", text: "12", qty: { amount: 12, kind: "count", base: "each" } },
      { canonical: "chicken", text: "2 lb", qty: { amount: 907.18474, kind: "mass", base: "g" } },
    ]);
    expect(button().disabled).toBe(false);
  });

  it("joins the parts with + and keeps the text within 40 characters", () => {
    const parts: ListItem["parts"] = [
      { amount: 2, kind: "count", base: "each" },
      { amount: 200, kind: "mass", base: "g" },
    ];
    show([item("onion", { parts, qty: parts[0] })]);
    expect((sent()[0] as { text: string }).text).toBe("2 + 7.1 oz");
    const many = Array.from({ length: 12 }, (_, i) => ({ amount: i + 1, kind: "count" as const, base: "each" as const, countUnit: `u${i}` }));
    show([item("onion", { parts: many, qty: many[0] })]);
    expect((sent()[0] as { text: string }).text.length).toBeLessThanOrEqual(40);
  });
});

// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SetTimerSheet } from "@/components/cook/SetTimerSheet";

vi.mock("@/lib/cook/ring", () => ({ unlockSound: vi.fn(), ring: vi.fn(), stopRing: vi.fn() }));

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
});

describe("SetTimerSheet: the full message", () => {
  it("clears when the person changes the time", async () => {
    const timers = { start: vi.fn(() => "full" as const) } as never;
    await act(async () => {
      root.render(<SetTimerSheet mealId="m1" mealName="Soup" timers={timers} onClose={() => {}} />);
    });
    const click = async (el: Element) => act(async () => (el as HTMLElement).click());
    const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.includes(text))!;
    await click(button("10 min"));
    await click(button("Start 10 min timer"));
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    await click(button("5 min"));
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });
});

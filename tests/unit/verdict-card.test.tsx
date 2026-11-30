// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { familyOfFive } from "@/lib/fixtures/household";

vi.mock("@/lib/db/queries/verdicts", () => ({
  saveVerdict: vi.fn(async () => {}),
  skipVerdict: vi.fn(async () => {}),
}));

import { VerdictCard } from "@/components/verdicts/VerdictCard";
import type { Ask } from "@/components/verdicts/useDinnerToAsk";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let tile: HTMLButtonElement;

const ask = { dinner: { mealId: "m1", date: "2026-11-25" }, meal: { id: "m1", name: "Bean soup" }, photo: null } as unknown as Ask;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  tile = document.createElement("button");
  tile.textContent = "Thursday's dinner";
  document.body.appendChild(tile);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  tile.remove();
});

async function answered(onDone: () => void) {
  act(() =>
    root.render(
      <VerdictCard ask={ask} dayName="Wednesday" people={familyOfFive} offline={false} onDone={onDone} sb={{} as never} householdId="h1" />,
    ),
  );
  const yes = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Everyone liked it"))!;
  await act(async () => yes.click());
  expect(host.querySelector('[data-testid="verdict-saved"]')).not.toBeNull();
}

describe("VerdictCard: Saved lets go at the next tap elsewhere", () => {
  it("stays while a tap elsewhere has only gone down, so the grid does not move under the finger", async () => {
    const onDone = vi.fn();
    await answered(onDone);
    act(() => {
      tile.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    });
    expect(host.querySelector('[data-testid="verdict-saved"]')).not.toBeNull();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("goes once that tap's click has reached what was tapped", async () => {
    const onDone = vi.fn();
    let tileSawCard: boolean | null = null;
    tile.addEventListener("click", () => {
      tileSawCard = host.querySelector('[data-testid="verdict-saved"]') !== null;
    });
    await answered(onDone);
    act(() => tile.click());
    expect(tileSawCard).toBe(true);
    expect(host.querySelector('[data-testid="verdict-saved"]')).toBeNull();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("is not dismissed by the very click that answered", async () => {
    const onDone = vi.fn();
    await answered(onDone);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("ignores a click whose target has already left the page (the answer or Save that ended it)", async () => {
    const onDone = vi.fn();
    await answered(onDone);
    const gone = document.createElement("button");
    document.body.appendChild(gone);
    gone.addEventListener("click", () => gone.remove());
    act(() => gone.click());
    expect(onDone).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="verdict-saved"]')).not.toBeNull();
  });

  it("a tap inside the card (Change) keeps it", async () => {
    const onDone = vi.fn();
    await answered(onDone);
    const saved = host.querySelector<HTMLElement>('[data-testid="verdict-saved"]')!;
    act(() => saved.querySelector("p")!.click());
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe("VerdictCard offline", () => {
  it("turns Skip off too, beside “This will keep until you’re back”, and skips nothing", async () => {
    const { skipVerdict } = await import("@/lib/db/queries/verdicts");
    vi.mocked(skipVerdict).mockClear();
    act(() =>
      root.render(
        <VerdictCard ask={ask} dayName="Wednesday" people={familyOfFive} offline onDone={() => {}} sb={{} as never} householdId="h1" />,
      ),
    );
    expect(host.textContent).toContain("This will keep until you’re back.");
    const skip = [...host.querySelectorAll("button")].find((b) => b.textContent?.includes("Skip"))!;
    expect(skip.disabled).toBe(true);
    await act(async () => skip.click());
    expect(skipVerdict).not.toHaveBeenCalled();
    expect(host.querySelector('[data-testid="verdict-card"]')).not.toBeNull();
  });
});

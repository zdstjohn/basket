// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PersonEditor } from "@/app/(app)/household/PersonEditor";
import { StalePersonError } from "@/lib/db/queries/household";
import type { Person } from "@/lib/domain/types";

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

const read: Person = {
  id: "p5", name: "Daughter", age: 4, diet: "none", appetite: 1, dislikes: ["olives"], allergies: [],
  updatedAt: "2026-11-30T10:00:00.000001+00:00",
};
const latest: Person = { ...read, dislikes: ["olives", "cilantro"], allergies: ["sesame"], updatedAt: "2026-11-30T10:00:02+00:00" };

const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);

describe("PersonEditor: a save the other phone got to first", () => {
  it("says so and shows the latest values in place of mine", async () => {
    const onSave = vi.fn(async () => {
      throw new StalePersonError(latest);
    });
    act(() => root.render(<PersonEditor initial={read} onSave={onSave} onCancel={() => {}} />));
    const appetiteSelect = [...host.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.textContent === "Big appetite"))!;
    act(() => {
      appetiteSelect.value = "1.25";
      appetiteSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(appetiteSelect.value).toBe("1.25");

    await act(async () => host.querySelector("form")!.requestSubmit());

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]).toMatchObject([{ appetite: 1.25, updatedAt: read.updatedAt }]);
    expect(host.textContent).toContain("Someone else changed this person. Here’s the latest.");
    expect(host.textContent).not.toContain("That didn’t save. Try again.");
    expect(appetiteSelect.value).toBe("1");
    expect(button("Remove sesame")).toBeDefined();
    expect(button("Remove cilantro")).toBeDefined();
    // Save is ready again, and the next save is made from the latest read.
    const onSave2 = vi.fn(async () => {});
    act(() => root.render(<PersonEditor initial={latest} onSave={onSave2} onCancel={() => {}} />));
    await act(async () => host.querySelector("form")!.requestSubmit());
    expect(onSave2.mock.calls[0]).toMatchObject([{ updatedAt: latest.updatedAt, allergies: ["sesame"] }]);
  });

  it("any other failure keeps my edits and says it didn’t save", async () => {
    const onSave = vi.fn(async () => {
      throw new Error("offline");
    });
    act(() => root.render(<PersonEditor initial={read} onSave={onSave} onCancel={() => {}} />));
    await act(async () => host.querySelector("form")!.requestSubmit());
    expect(host.textContent).toContain("That didn’t save. Try again.");
    expect(host.textContent).not.toContain("Someone else changed this person.");
  });

  it("shows one notice at a time, in a status region that stays in the page", async () => {
    const onSave = vi.fn(async () => {
      throw new StalePersonError(latest);
    });
    act(() => root.render(<PersonEditor initial={read} onSave={onSave} onCancel={() => {}} />));
    const status = host.querySelector('[role="status"]')!;
    expect(status.textContent).toBe("");
    await act(async () => host.querySelector("form")!.requestSubmit());
    expect(host.querySelector('[role="status"]')).toBe(status);
    expect(status.textContent).toBe("Someone else changed this person. Here’s the latest.");
    // Then the other phone changes them again, and this one hears it live: that notice takes the place of the first.
    const again: Person = { ...latest, dislikes: ["olives", "cilantro", "beets"], updatedAt: "2026-11-30T10:00:09+00:00" };
    act(() => root.render(<PersonEditor initial={again} onSave={onSave} onCancel={() => {}} />));
    expect(host.querySelector('[role="status"]')).toBe(status);
    expect(status.textContent).toBe("Changed on the other phone. Your edits are kept; check before saving.");
    expect(host.textContent).not.toContain("Here’s the latest.");
  });
});

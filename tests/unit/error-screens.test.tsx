// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppError from "@/app/(app)/error";
import RootError from "@/app/error";
import GlobalError from "@/app/global-error";
import NotFound from "@/app/not-found";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Audit, Dec 21: with no error screen, one crash showed a bare "Application error" page with no way back.
describe("error screens", () => {
  let host: HTMLDivElement;
  let root: Root;
  let err: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    err = vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    err.mockRestore();
  });

  it.each([
    ["a screen", AppError],
    ["sign-in and setup", RootError],
  ])("%s: says so in plain words and Try again retries", (_n, Screen) => {
    const retry = vi.fn();
    act(() => root.render(<Screen error={new Error("secret detail")} retry={retry} />));
    expect(host.textContent).toContain("Something went wrong");
    expect(host.textContent).not.toContain("secret detail");
    const button = [...host.querySelectorAll("button")].find((b) => b.textContent === "Try again")!;
    act(() => button.click());
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("the whole page failing still offers Try again", () => {
    // A document can't be rendered inside a div; the parts are checked on the element tree.
    const html = JSON.stringify(GlobalError({ error: new Error("x"), retry: vi.fn() }));
    expect(html).toContain("Something went wrong");
    expect(html).toContain("Try again");
  });

  it("an address that doesn’t exist links back to this week", () => {
    act(() => root.render(<NotFound />));
    expect(host.textContent).toContain("That page isn’t here");
    expect(host.querySelector("a")?.getAttribute("href")).toBe("/week");
  });
});

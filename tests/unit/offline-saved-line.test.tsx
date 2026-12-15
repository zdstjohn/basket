// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { OfflineSavedLine } from "@/components/household/OfflineSavedLine";
import { resetOfflineSaved, setOfflineSaved } from "@/components/useOfflineShell";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resetOfflineSaved();
});

describe("OfflineSavedLine", () => {
  it("counts files while saving", () => {
    act(() => root.render(<OfflineSavedLine enabled />));
    act(() => setOfflineSaved({ saved: false, kept: 38, asked: 51 }));
    expect(host.textContent).toBe("Saving for offline… 38 of 51");
  });
  it("says saved only when every screen is", () => {
    act(() => root.render(<OfflineSavedLine enabled />));
    act(() => setOfflineSaved({ saved: true, kept: 51, asked: 51 }));
    expect(host.textContent).toBe("Saved for offline · all screens");
  });
  it("shows nothing before the worker has answered, or where there is no worker", () => {
    act(() => root.render(<OfflineSavedLine enabled />));
    expect(host.textContent).toBe("");
    act(() => root.render(<OfflineSavedLine enabled={false} />));
    act(() => setOfflineSaved({ saved: true, kept: 1, asked: 1 }));
    expect(host.textContent).toBe("");
  });
});

// @vitest-environment jsdom
import { act, useState } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { TextAreaField, TextField } from "@/components/ui/Field";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function Search({ area = false }: { area?: boolean }) {
  const [q, setQ] = useState("");
  const [ticks, setTicks] = useState(0);
  return (
    <form>
      {area ? (
        <TextAreaField label="Recipe" value={q} onChange={(e) => setQ(e.target.value)} />
      ) : (
        <TextField label="Dinner" value={q} onChange={(e) => setQ(e.target.value)} />
      )}
      <button type="submit" disabled={!q.trim()}>
        Search
      </button>
      {/* Any later render of the form, as a loaded draft or a timer would cause. */}
      <button type="button" onClick={() => setTicks(ticks + 1)}>
        Render {ticks}
      </button>
    </form>
  );
}

/** Server HTML in the page, text typed into it, then the page wakes up. */
function typeThenHydrate(ui: React.ReactElement, selector: string, typed: string): HTMLElement {
  const host = document.createElement("div");
  host.innerHTML = renderToString(ui);
  document.body.appendChild(host);
  (host.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement).value = typed;
  act(() => {
    root = hydrateRoot(host, ui);
  });
  return host;
}

describe("text typed before the page wakes up", () => {
  for (const [kind, selector, area] of [
    ["a text field", "input", false],
    ["a text area", "textarea", true],
  ] as const) {
    it(`${kind}: is kept in state, so the button sees it and a later render keeps it`, () => {
      const host = typeThenHydrate(<Search area={area} />, selector, "tacos");
      const field = host.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement;
      const search = host.querySelector('button[type="submit"]') as HTMLButtonElement;
      expect(field.value).toBe("tacos");
      expect(search.disabled).toBe(false);
      act(() => (host.querySelector('button[type="button"]') as HTMLButtonElement).click());
      expect(field.value).toBe("tacos");
      expect(search.disabled).toBe(false);
    });
  }

  it("leaves an untouched field alone", () => {
    const host = typeThenHydrate(<Search />, "input", "");
    expect((host.querySelector("input") as HTMLInputElement).value).toBe("");
    expect((host.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(true);
  });
});

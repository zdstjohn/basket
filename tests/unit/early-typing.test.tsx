// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { TextAreaField, TextField } from "@/components/ui/Field";
import { EARLY_TYPING_SCRIPT } from "@/lib/early-typing";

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

describe("typing React missed after the field is live", () => {
  function Lossy({ dropFirst, clearOnEnter }: { dropFirst?: boolean; clearOnEnter?: boolean }) {
    const [q, setQ] = useState("");
    const [dropped, setDropped] = useState(false);
    return (
      <TextField
        label="Dinner"
        value={q}
        onKeyDown={(e) => {
          if (clearOnEnter && e.key === "Enter") setQ("");
        }}
        onChange={(e) => {
          // A lost update: React saw the event but the state never changed (as when hydration swallowed it).
          if (dropFirst && !dropped) {
            setDropped(true);
            return;
          }
          setQ(e.target.value);
        }}
      />
    );
  }
  const typeInto = (el: HTMLInputElement, text: string) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      set.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const mount = (ui: React.ReactElement) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    act(() => {
      root = createRoot(host);
      root.render(ui);
    });
    return host.querySelector("input") as HTMLInputElement;
  };

  it("passes the text on again one tick later, so it is not lost", async () => {
    const field = mount(<Lossy dropFirst />);
    typeInto(field, "tacos");
    expect(field.value).toBe(""); // React put it back to its (empty) state
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(field.value).toBe("tacos");
  });

  it("leaves a field its owner cleared right after typing alone", async () => {
    const field = mount(<Lossy clearOnEnter />);
    typeInto(field, "mushrooms");
    act(() => void field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(field.value).toBe("");
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(field.value).toBe("");
  });
});

describe("the head script", () => {
  it("remembers text typed into a field before it was drawn again from scratch, and the new field takes it", async () => {
    window.eval(EARLY_TYPING_SCRIPT);
    const old = document.createElement("input");
    old.id = "meal";
    document.body.appendChild(old);
    old.value = "tacos";
    old.dispatchEvent(new Event("input", { bubbles: true }));
    old.remove(); // the server's field is thrown away and React draws a new one
    function WithId() {
      const [q, setQ] = useState("");
      return <TextField id="meal" label="Dinner" value={q} onChange={(e) => setQ(e.target.value)} />;
    }
    const host2 = document.createElement("div");
    document.body.appendChild(host2);
    act(() => {
      root = createRoot(host2);
      root.render(<WithId />);
    });
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect((host2.querySelector("input") as HTMLInputElement).value).toBe("tacos");
  });
});

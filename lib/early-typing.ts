/**
 * Typing that React did not see. On a slow phone the server HTML is on screen before the scripts run, and a person
 * types into it. React can then miss that text: hydration keeps it in the field but not in state, an input event that
 * lands while a part of the page is still waking up can be dropped, and the next render puts the field back to empty.
 *
 * EARLY_TYPING_SCRIPT runs in the page head before anything else and remembers what was typed into a field that no
 * component has taken over yet. The text fields (components/ui/Field.tsx) read it when they mount and pass it to their
 * own onChange; after that they check, one tick after each input, that React kept what was typed.
 */

export interface EarlyTyping {
  /** Fields a component has taken over; typing into them is React's to handle. */
  live: WeakSet<Element>;
  /** What was typed into each field before it was taken over. */
  byEl: WeakMap<Element, string>;
  /** The same, by the field's own id, for a field React drew again from scratch. Ids from useId change, so they are left out. */
  byId: Record<string, string>;
}

/** The fixed ids React's useId makes (":r1:", "_r_1_", "_R_abc_"): they are not the same on the server and on a fresh render. */
export const GENERATED_ID = /^(?:_[rR]_|:r)/;

function capture(generatedId: string): void {
  const generated = new RegExp(generatedId);
  const store: EarlyTyping = { live: new WeakSet(), byEl: new WeakMap(), byId: {} };
  (window as unknown as { __bkEarly?: EarlyTyping }).__bkEarly = store;
  document.addEventListener(
    "input",
    (e) => {
      const t = e.target as HTMLInputElement | HTMLTextAreaElement | null;
      if (!t || (t.tagName !== "INPUT" && t.tagName !== "TEXTAREA") || store.live.has(t)) return;
      store.byEl.set(t, t.value);
      if (t.id && !generated.test(t.id)) store.byId[t.id] = t.value;
    },
    true,
  );
}

export const EARLY_TYPING_SCRIPT = `(${capture})(${JSON.stringify(GENERATED_ID.source)})`;

/** The page's record of early typing, if the head script ran. */
export function earlyTyping(): EarlyTyping | null {
  return typeof window === "undefined" ? null : ((window as unknown as { __bkEarly?: EarlyTyping }).__bkEarly ?? null);
}

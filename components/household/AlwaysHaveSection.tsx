"use client";

import { AddBox } from "@/components/household/AddBox";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@/lib/db/client";
import { addAlwaysHave, listAlwaysHave, removeAlwaysHave } from "@/lib/db/queries/list";
import type { Household } from "@/lib/db/rows";
import { Chip } from "@/components/ui/Chip";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { ghostButton } from "@/lib/ui";

const SUGGESTED = ["salt", "pepper", "cooking oil"];
const DISMISSED_KEY = "always-have-suggested";
const displayName = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function dismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

/** Things you never need to buy. They show up on the list under "Skipped, you have them". */
export function AlwaysHaveSection({ household }: { household: Household }) {
  const sb = useMemo(() => createBrowserClient(), []);
  const [names, setNames] = useState<string[] | null>(null);
  const [hideSuggestions, setHideSuggestions] = useState(true);
  const [error, setError] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    setLoadFailed(false);
    listAlwaysHave(sb, household.id)
      .then(setNames)
      .catch(() => setLoadFailed(true));
  }, [sb, household.id]);

  useEffect(() => {
    // Read after mount: localStorage does not exist on the server.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHideSuggestions(dismissed());
    load();
  }, [load]);

  async function add(name: string): Promise<boolean> {
    const canonical = name.trim().toLowerCase();
    if (!canonical || names?.includes(canonical)) return true;
    setError(false);
    try {
      await addAlwaysHave(sb, household.id, canonical);
      setNames((n) => [...(n ?? []), canonical]);
      return true;
    } catch {
      setError(true);
      return false;
    }
  }

  async function remove(name: string) {
    setError(false);
    try {
      await removeAlwaysHave(sb, household.id, name);
      setNames((n) => (n ?? []).filter((x) => x !== name));
    } catch {
      setError(true);
    }
  }

  function dismiss() {
    try {
      localStorage.setItem(DISMISSED_KEY, "1");
    } catch {
      // Not remembering is fine.
    }
    setHideSuggestions(true);
  }

  const suggestions = hideSuggestions || !names ? [] : SUGGESTED.filter((s) => !names.includes(s));

  return (
    <section aria-labelledby="always-home" className="flex flex-col gap-3">
      <div>
        <h2 id="always-home" className="font-display text-title text-ink">Always at home</h2>
        <p className="text-small text-ink-soft">Stays off the list, even when a dinner needs it.</p>
      </div>
      {names === null && !loadFailed && (
        <>
          <SkeletonLines lines={2} size="body" />
          <Loading label="Loading what is always at home" />
        </>
      )}
      {loadFailed && <ErrorBanner message="We couldn’t load this list." actionLabel="Try again" onAction={load} />}
      {names && names.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {names.map((n) => (
            <li key={n}>
              <Chip removeLabel={`Remove ${displayName(n)}`} onRemove={() => void remove(n)}>
                {displayName(n)}
              </Chip>
            </li>
          ))}
        </ul>
      )}
      {suggestions.length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-small text-ink-soft">Most kitchens have these:</p>
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <button key={s} type="button" aria-label={`Add ${s}`} onClick={() => void add(s)} className={ghostButton}>
                + {displayName(s)}
              </button>
            ))}
            <button type="button" onClick={dismiss} className={ghostButton}>
              Not now
            </button>
          </div>
        </div>
      )}
      <AddBox label="Add something always at home" onAdd={add} />
      {error && <ErrorBanner message="That didn’t save. Try again." />}
    </section>
  );
}

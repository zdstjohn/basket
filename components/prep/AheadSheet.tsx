"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Sheet } from "@/components/Sheet";
import { Button, IconButton } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Switch } from "@/components/ui/Switch";
import { ErrorBanner } from "@/components/ui/states";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { setMealPrep } from "@/lib/db/queries/meals";
import type { Database } from "@/lib/db/types";
import { byTime, clockWords, hoursWords, MAX_PREP, newPrepItem, type PrepItem } from "@/lib/domain/prep";

/** 0.5, 1, 1.5 … 12. */
const HOURS = Array.from({ length: 24 }, (_, i) => (i + 1) / 2);
/** The hours an item gets when it is first set to "Hours before dinner". */
const FIRST_HOURS = 1;

/** The line under an hours item: when it is due with tonight's dinner time. */
function hoursNote(item: PrepItem, dinnerTime: string): string {
  const by = byTime(item, dinnerTime);
  if (by === null) return "That’s before midnight; pick fewer hours.";
  const dinner = clockWords(dinnerTime);
  return item.on
    ? `With dinner at ${dinner}, that’s by ${clockWords(by)}.`
    : `Off. With dinner at ${dinner}, that would be by ${clockWords(by)}.`;
}

/** What this dinner needs done ahead, as the household wants it. Saving makes the list theirs: the recipe no longer changes it. */
export function AheadSheet({
  sb,
  mealId,
  mealName,
  items: initial,
  dinnerTime,
  onChanged,
  onClose,
}: {
  sb: SupabaseClient<Database>;
  mealId: string;
  mealName: string;
  items: PrepItem[];
  dinnerTime: string;
  onChanged: () => Promise<void>;
  onClose: () => void;
}) {
  const [items, setItems] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const offline = useOffline();
  // The row just added: its text box takes focus once it is on the page.
  const [focusId, setFocusId] = useState<string | null>(null);
  useEffect(() => {
    if (focusId !== null) document.getElementById(`ahead-text-${focusId}`)?.focus();
  }, [focusId]);

  const change = (id: string, patch: Partial<PrepItem>) => setItems((all) => all.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  const anyEmpty = items.some((p) => p.text.trim() === "");

  async function save() {
    if (busy || anyEmpty || offline) return;
    setBusy(true);
    setFailed(false);
    try {
      await setMealPrep(sb, mealId, items.map((p) => ({ ...p, text: p.text.trim() })));
    } catch {
      setFailed(true);
      setBusy(false);
      return;
    }
    // The save held; a failed reload does not keep the sheet open (realtime brings the change too).
    await onChanged().catch(() => {});
    setBusy(false);
    onClose();
  }

  return (
    <Sheet label="To do ahead" title="To do ahead" onClose={onClose}>
      <form
        className="flex flex-col gap-4 px-4 pb-6 pt-1"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="-mt-1 break-words text-small text-ink-soft">{mealName}</p>

        {items.length === 0 ? (
          <p className="text-body text-ink">Nothing to do ahead for this one, as far as we can tell from the recipe.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {items.map((item) => (
              <li key={item.id} data-testid="ahead-item" className="flex flex-col gap-2 py-3 first:pt-0">
                <div className="flex items-end gap-2">
                  <TextField
                    id={`ahead-text-${item.id}`}
                    label="What to do"
                    type="text"
                    maxLength={80}
                    autoComplete="off"
                    value={item.text}
                    onChange={(e) => change(item.id, { text: e.target.value })}
                    className="min-w-0 flex-1"
                  />
                  <IconButton
                    icon={X}
                    label={`Remove: ${item.text}`}
                    disabled={busy}
                    onClick={() => setItems((all) => all.filter((p) => p.id !== item.id))}
                    className="shrink-0"
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-small text-ink">Remind us</span>
                  <Switch checked={item.on} label={`Remind us: ${item.text}`} disabled={busy} onChange={(on) => change(item.id, { on })} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <SelectField
                    label="When"
                    value={item.when}
                    onChange={(e) =>
                      change(
                        item.id,
                        e.target.value === "hours_before"
                          ? { when: "hours_before", hours: item.hours ?? FIRST_HOURS }
                          : { when: "night_before", hours: null },
                      )
                    }
                    className="min-w-0 flex-1"
                  >
                    <option value="night_before">The night before</option>
                    <option value="hours_before">Hours before dinner</option>
                  </SelectField>
                  {item.when === "hours_before" && (
                    <SelectField
                      label="Hours before dinner"
                      value={String(item.hours ?? FIRST_HOURS)}
                      onChange={(e) => change(item.id, { hours: Number(e.target.value) })}
                      className="min-w-0 flex-1"
                    >
                      {HOURS.map((h) => (
                        <option key={h} value={String(h)}>
                          {hoursWords(h)}
                        </option>
                      ))}
                    </SelectField>
                  )}
                </div>
                {item.when === "hours_before" && <p className="text-small text-ink-soft">{hoursNote(item, dinnerTime)}</p>}
              </li>
            ))}
          </ul>
        )}

        {items.length < MAX_PREP && (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              const fresh = newPrepItem();
              setItems((all) => [...all, fresh]);
              setFocusId(fresh.id);
            }}
          >
            + Add something to do ahead
          </Button>
        )}

        {offline && <p className="text-small text-ink-soft">You’re offline. Your changes will keep here until you’re back.</p>}
        {failed && <ErrorBanner message="That didn’t save. Try again." />}
        <Button variant="main" type="submit" busy={busy} busyLabel="Saving…" disabled={busy || anyEmpty || offline}>
          Save
        </Button>
      </form>
    </Sheet>
  );
}

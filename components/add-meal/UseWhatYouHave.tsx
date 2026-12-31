"use client";

import { useState, type ReactElement } from "react";
import { Check, Plus } from "lucide-react";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ghostButton } from "@/lib/ui";

const CHIP = "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-pill px-3 text-small font-semibold break-words bk-press";

/**
 * The week's foods to use up, as buttons: a chosen one keeps the dinners that use it. The same list the planner asks
 * for, so a food added here stays off the shopping list too.
 */
export function UseWhatYouHave({
  foods,
  picked,
  onToggle,
  onAdd,
  onRemove,
  offline,
}: {
  foods: string[];
  picked: string[];
  onToggle: (food: string) => void;
  /** What went wrong, or null once it is on the list. */
  onAdd: (food: string) => Promise<string | null>;
  onRemove: (food: string) => Promise<string | null>;
  offline: boolean;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [say, setSay] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<string | null>) => {
    if (busy) return false;
    setBusy(true);
    try {
      const said = await work();
      setSay(said);
      return said === null;
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Use what you have" className="bk-gutter mt-4 flex flex-col gap-2">
      <h2 className="font-display text-title text-ink">Use what you have</h2>
      <div className="flex flex-wrap gap-2">
        {foods.map((food) => {
          const on = picked.includes(food);
          return (
            <button key={food} type="button" aria-pressed={on} onClick={() => onToggle(food)} className={`${CHIP} ${on ? "bg-accent text-on-accent" : "text-ink ring-1 ring-inset ring-ink"}`}>
              {on && <Icon icon={Check} size={18} />}
              {food}
            </button>
          );
        })}
        <button type="button" onClick={() => setOpen(true)} className={`${ghostButton} min-h-11 px-3`}>
          <Icon icon={Plus} size={18} />
          Add a food
        </button>
      </div>
      {open && (
        <Sheet label="Use what you have" title="Use what you have" onClose={() => { setOpen(false); setSay(null); }}>
          <div className="flex flex-col gap-3 px-4 pb-6">
            <p className="text-small text-ink-soft">Foods here stay off the shopping list this week.</p>
            {foods.length > 0 && (
              <ul aria-label="What you have" className="flex flex-wrap gap-2">
                {foods.map((food) => (
                  <li key={food} className="max-w-full">
                    <Chip removeLabel={`Remove ${food}`} onRemove={() => void run(() => onRemove(food))} disabled={offline || busy} className="max-w-full break-words">
                      {food}
                    </Chip>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="flex items-start gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (typed.trim()) void run(() => onAdd(typed)).then((ok) => ok && setTyped(""));
              }}
            >
              <TextField
                className="min-w-0 flex-1"
                label="Add a food"
                hideLabel
                placeholder="spinach"
                maxLength={40}
                enterKeyHint="done"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                disabled={offline}
              />
              <Button variant="ghost" type="submit" className="min-h-12" disabled={offline || busy}>
                Add
              </Button>
            </form>
            <p role="status" className={say || offline ? "text-small text-ink-soft" : "sr-only"}>
              {offline ? "You’re offline. Connect to change this." : say}
            </p>
          </div>
        </Sheet>
      )}
    </section>
  );
}

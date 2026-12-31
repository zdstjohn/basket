"use client";

import { useState, type ReactElement } from "react";
import { Check, Plus } from "lucide-react";
import { addFood, chipNote } from "@/components/household/FoodChips";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { ErrorBanner } from "@/components/ui/states";
import { COMMON_ALLERGENS } from "@/lib/domain/families";
import { barBottom, ghostButton, textAction } from "@/lib/ui";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export interface AllergyRow {
  key: number;
  /** "Son, 8" */
  label: string;
  allergies: string[];
}

/** Setup's second step: each person's allergies, by tapping the common ones or typing another. */
export function AllergyStep({
  people,
  onChange,
  onNext,
  busy,
  error,
}: {
  people: AllergyRow[];
  onChange: (key: number, allergies: string[]) => void;
  onNext: () => void;
  busy: boolean;
  error: string | null;
}): ReactElement {
  // Someone's choices open when asked for, and stay open while they have an allergy.
  const [open, setOpen] = useState<ReadonlySet<number>>(new Set());
  const [typing, setTyping] = useState<{ key: number; text: string; error: string | null } | null>(null);
  const none = people.every((p) => p.allergies.length === 0);

  /** Keeps what is in the box; false when it can't be added. */
  function keepTyped(): boolean {
    if (!typing) return true;
    const person = people.find((p) => p.key === typing.key);
    if (!person || !typing.text.trim()) {
      setTyping(null);
      return true;
    }
    const r = addFood(person.allergies, typing.text);
    if (r.error) {
      setTyping({ ...typing, error: r.error });
      return false;
    }
    onChange(person.key, r.list);
    setTyping(null);
    return true;
  }

  return (
    <>
      <div className="bk-gutter flex flex-1 flex-col pb-6">
        <ul className="divide-y divide-line">
          {people.map((p) => {
            const shown = open.has(p.key) || p.allergies.length > 0;
            const own = p.allergies.filter((a) => !COMMON_ALLERGENS.includes(a));
            return (
              <li key={p.key}>
                <fieldset className="min-w-0 py-4">
                  <legend className="float-left mb-2 w-full text-item text-ink">{p.label}</legend>
                  <div className="clear-both flex flex-wrap gap-2">
                    {!shown ? (
                      <button type="button" className={ghostButton} aria-label={`Add an allergy for ${p.label}`} onClick={() => setOpen(new Set([...open, p.key]))}>
                        <Icon icon={Plus} size={18} />
                        Add an allergy
                      </button>
                    ) : (
                      <>
                        {[...COMMON_ALLERGENS, ...own].map((a) => {
                          const on = p.allergies.includes(a);
                          return (
                            <button
                              key={a}
                              type="button"
                              aria-pressed={on}
                              className={`${ghostButton} ${on ? "bg-accent! text-on-accent! ring-accent!" : ""}`}
                              onClick={() => {
                                setOpen(new Set([...open, p.key]));
                                onChange(p.key, on ? p.allergies.filter((x) => x !== a) : [...p.allergies, a]);
                              }}
                            >
                              {on && <Icon icon={Check} size={18} />}
                              {cap(a)}
                            </button>
                          );
                        })}
                        {typing?.key !== p.key && (
                          <button
                            type="button"
                            className={ghostButton}
                            aria-label={`Another allergy for ${p.label}`}
                            onClick={() => {
                              if (keepTyped()) setTyping({ key: p.key, text: "", error: null });
                            }}
                          >
                            <Icon icon={Plus} size={18} />
                            Other
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {typing?.key === p.key && (
                    <div className="mt-2 flex items-start gap-2">
                      <TextField
                        className="min-w-0 flex-1"
                        label={`Another allergy for ${p.label}`}
                        hideLabel
                        autoFocus
                        placeholder="Type an allergy"
                        value={typing.text}
                        error={typing.error ?? undefined}
                        onChange={(e) => setTyping({ key: p.key, text: e.target.value, error: null })}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter") return;
                          e.preventDefault();
                          keepTyped();
                        }}
                      />
                      <Button variant="ghost" onClick={keepTyped}>
                        Add
                      </Button>
                    </div>
                  )}
                  {own.map((a) => {
                    const note = chipNote(a);
                    return note && <p key={a} className="mt-2 text-small text-ink-soft">{note}</p>;
                  })}
                </fieldset>
              </li>
            );
          })}
        </ul>
        <p className="border-t border-line pt-4 text-small text-ink-soft">Basket only reads ingredient names, so it can miss things. Always check labels.</p>
        {error && (
          <div className="pt-4">
            <ErrorBanner message={error} />
          </div>
        )}
      </div>
      <div className={`${barBottom} flex flex-col items-center`}>
        <Button
          variant="main"
          busy={busy}
          busyLabel="Saving…"
          onClick={() => {
            // A typed allergy left in its box is added before the step moves on; the next tap goes on with it kept.
            if (typing?.text.trim()) keepTyped();
            else onNext();
          }}
        >
          {typing?.text.trim() ? "Add this allergy" : "Next"}
        </Button>
        {none && !typing?.text.trim() && (
          <button type="button" className={textAction} disabled={busy} onClick={onNext}>
            No allergies
          </button>
        )}
      </div>
    </>
  );
}

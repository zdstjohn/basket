"use client";

import { AddBox } from "@/components/household/AddBox";
import { X } from "lucide-react";
import { readAdded } from "@/lib/list/added";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createBrowserClient } from "@/lib/db/client";
import { deleteStaple, listStaples, saveStaple, type Staple } from "@/lib/db/queries/list";
import type { Household } from "@/lib/db/rows";
import type { Role } from "@/lib/domain/types";
import { ROLE_LABELS, ROLES } from "@/lib/list/groups";
import { Button, IconButton } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Qty } from "@/components/ui/Qty";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { Switch } from "@/components/ui/Switch";
import { quantityOrCount } from "@/lib/domain/units";
import { dangerGhost, ghostButton } from "@/lib/ui";

interface Draft {
  id: string;
  name: string;
  amount: string;
  unit: string;
  role: Role;
  active: boolean;
}

const displayName = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Things bought every week. They are added to the shopping list on top of the dinners. */
export function StaplesSection({ household }: { household: Household }) {
  const sb = useMemo(() => createBrowserClient(), []);
  const [staples, setStaples] = useState<Staple[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setStaples(await listStaples(sb, household.id));
      setLoadFailed(false);
      setError(null); // a good load clears a save message left by an earlier failure
    } catch {
      setLoadFailed(true);
    }
  }, [sb, household.id]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || saving) return;
    const amount = Number(draft.amount);
    if (!draft.name.trim() || !(amount > 0)) {
      setError("It needs a name and an amount above zero.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await saveStaple(sb, household.id, {
        id: draft.id,
        canonical: draft.name,
        amount,
        unit: draft.unit.trim() || "each",
        role: draft.role,
        active: draft.active,
      });
      setDraft(null);
      await load();
    } catch {
      setError("That didn’t save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function add(text: string): Promise<boolean> {
    const line = readAdded(text);
    if (!line) {
      setError("Type what to buy, like milk or 2 lb apples.");
      return false;
    }
    if (staples?.some((s) => s.canonical === line.canonical && s.active)) return true;
    setError(null);
    try {
      // One that was paused starts again rather than being there twice.
      const paused = staples?.find((s) => s.canonical === line.canonical);
      await saveStaple(sb, household.id, { ...line, id: paused?.id, active: true });
      await load();
      return true;
    } catch {
      setError("That didn’t save. Try again.");
      return false;
    }
  }

  async function remove(id: string) {
    try {
      await deleteStaple(sb, id);
      setDraft(null);
      await load();
    } catch {
      setError("That didn’t save. Try again.");
    }
  }

  const editor = (draft: Draft) => (
            <li key={draft.id} className="py-3">
              <form onSubmit={save} className="grid gap-3">
                <TextField label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                <div className="grid grid-cols-2 gap-3">
                  <TextField label="Amount" inputMode="decimal" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
                  <TextField label="Unit" value={draft.unit} placeholder="each, lb, gallon" onChange={(e) => setDraft({ ...draft, unit: e.target.value })} />
                </div>
                <SelectField label="Type" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value as Role })}>
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </SelectField>
                <div className="flex min-h-11 items-center justify-between gap-3">
                  <span className="text-small text-ink">Buy it every week</span>
                  <Switch label="Buy it every week" checked={draft.active} onChange={(active) => setDraft({ ...draft, active })} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="submit" variant="ghost" busy={saving} busyLabel="Saving…">
                    Save
                  </Button>
                  <button type="button" onClick={() => setDraft(null)} className={ghostButton}>
                    Cancel
                  </button>
                    <button type="button" onClick={() => void remove(draft.id)} className={`${dangerGhost} ml-auto`}>
                      Delete
                    </button>
                </div>
              </form>
            </li>
  );

  return (
    <section aria-labelledby="every-week" className="flex flex-col gap-3">
      <div>
        <h2 id="every-week" className="font-display text-title text-ink">Buy every week</h2>
        <p className="text-small text-ink-soft">Goes on every shopping list.</p>
      </div>
      {staples === null && !loadFailed && (
        <>
          <SkeletonLines lines={3} size="body" />
          <Loading label="Loading what you buy every week" />
        </>
      )}
      {loadFailed && <ErrorBanner message="We couldn’t load this list." actionLabel="Try again" onAction={() => void load()} />}
      {staples !== null && staples.length > 0 && (
        <ul className="divide-y divide-line border-b border-line">
          {staples.map((s) => draft?.id === s.id ? editor(draft) : (
            <li key={s.id} data-testid="staple-row" className="flex min-h-13 items-center gap-2">
              <button
                type="button"
                onClick={() => setDraft({ id: s.id, name: s.canonical, amount: String(s.amount), unit: s.unit, role: s.role, active: s.active })}
                className={`min-h-13 min-w-0 flex-1 py-2 text-left ${s.active ? "text-ink" : "text-ink-soft"}`}
              >
                <span className="break-words text-item">{displayName(s.canonical)}</span>{" "}
                <span className="text-body text-ink-soft"><Qty q={quantityOrCount(s.amount, s.unit)} /></span>
                {!s.active && <span className="block text-small text-ink-soft">Paused</span>}
                <span className="sr-only">, change</span>
              </button>
              <IconButton icon={X} label={`Remove ${displayName(s.canonical)}`} onClick={() => void remove(s.id)} className="-mr-2.5" />
            </li>
          ))}
        </ul>
      )}
      {staples?.length === 0 && <p className="text-small text-ink-soft">Nothing yet. Milk, eggs, bread?</p>}
      {error && <ErrorBanner message={error} />}
      <AddBox label="Add something to buy every week" onAdd={add} />
    </section>
  );
}

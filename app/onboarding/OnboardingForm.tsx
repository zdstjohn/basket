"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DIETS, PersonRow } from "@/components/PersonRow";
import { ChevronLeft } from "lucide-react";
import { AllergyStep } from "./AllergyStep";
import { StoreStep } from "./StoreStep";
import type { StoreChoice } from "@/components/StorePicker";
import { updateHousehold } from "@/lib/db/queries/household";
import { Button, IconButton } from "@/components/ui/Button";
import { SelectField, TextField } from "@/components/ui/Field";
import { Segmented } from "@/components/ui/Segmented";
import { ErrorBanner } from "@/components/ui/states";
import { createBrowserClient } from "@/lib/db/client";
import { formatDollars, formatExtra, parseMoneyToCents } from "@/lib/domain/money-input";
import { saveOnboarding } from "@/lib/onboarding/save";
import type { Diet } from "@/lib/domain/types";
import { barBottom } from "@/lib/ui";

interface Row {
  key: number;
  name: string;
  age: string;
  diet: Diet;
  appetite: number;
  allergies: string[];
}

const APPETITES: { id: string; label: string; value: number }[] = [
  { id: "small", label: "Small", value: 0.75 },
  { id: "typical", label: "Typical", value: 1 },
  { id: "big", label: "Big", value: 1.25 },
];

const blankRow = (key: number): Row => ({ key, name: "", age: "", diet: "none", appetite: 1, allergies: [] });
const BUDGET_ERROR = "Enter an amount like $200.";

export interface ExistingHousehold {
  id: string;
  name: string;
  budgetCents: number;
  cushionCents: number;
}

/** Setup, one thing at a time: who is eating and the budget, then allergies, then the store (when stores can be looked up). */
export function OnboardingForm({ existing, stores }: { existing: ExistingHousehold | null; stores: boolean }) {
  const router = useRouter();
  const sb = useRef(createBrowserClient()).current;
  const nextKey = useRef(1);
  const createdId = useRef<string | null>(existing?.id ?? null); // survives a retry after a partial save
  const [householdName, setHouseholdName] = useState(existing?.name ?? "");
  const [rows, setRows] = useState<Row[]>([blankRow(0)]);
  const [open, setOpen] = useState<number | null>(0); // exactly one editor is open at a time
  const [focusKey, setFocusKey] = useState<number | null>(null); // an editor the person opened, so it takes focus
  const [budget, setBudget] = useState(existing ? formatDollars(existing.budgetCents) : "$200");
  const [cushion, setCushion] = useState(existing ? formatExtra(existing.cushionCents) : "+$25");
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [cushionError, setCushionError] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const progress = useRef({ peopleSaved: false });
  const top = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editor = useRef<HTMLFieldSetElement>(null);
  const addButton = useRef<HTMLDivElement>(null);
  const focusAdd = useRef(false); // set when the open person was removed, so focus has somewhere to land
  useEffect(() => {
    if (focusAdd.current) {
      focusAdd.current = false;
      addButton.current?.querySelector("button")?.focus();
    }
  });

  function go(next: 1 | 2 | 3) {
    setError(null);
    setStep(next);
    window.scrollTo(0, 0);
    // The new step's name is what a screen reader hears next.
    requestAnimationFrame(() => top.current?.focus());
  }
  function finish() {
    router.push("/week");
    router.refresh();
  }

  const patch = (key: number, change: Partial<Row>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)));

  /** True when the open editor can close into a row; otherwise shows what is missing. */
  function closeOpen(): boolean {
    const fields = editor.current?.querySelectorAll("input");
    if (fields) {
      for (const f of fields) if (!f.reportValidity()) return false;
    }
    return true;
  }

  function addPerson() {
    if (open !== null && !closeOpen()) return;
    const key = nextKey.current++;
    setRows((list) => [...list, blankRow(key)]);
    setOpen(key);
    setFocusKey(key);
  }

  function reopen(key: number) {
    if (open === key) return;
    if (open !== null && !closeOpen()) return;
    setOpen(key);
    setFocusKey(key);
  }

  function removePerson(key: number) {
    setRows((list) => list.filter((x) => x.key !== key));
    setOpen(null);
    focusAdd.current = true;
  }

  function toAllergies(e: FormEvent) {
    e.preventDefault();
    const budgetCents = parseMoneyToCents(budget);
    const cushionCents = parseMoneyToCents(cushion);
    setBudgetError(budgetCents === null ? BUDGET_ERROR : null);
    setCushionError(cushionCents === null ? BUDGET_ERROR : null);
    if (budgetCents === null || cushionCents === null) {
      setError(null); // an old banner would say something that is no longer true
      return;
    }
    const name = householdName.trim();
    if (!name || rows.some((r) => !r.name.trim())) {
      setError("Give the household and everyone in it a name.");
      return;
    }
    go(2);
  }

  /** Saves everyone with their allergies. Coming back a step and going on again saves over it. */
  async function save() {
    const budgetCents = parseMoneyToCents(budget);
    const cushionCents = parseMoneyToCents(cushion);
    if (budgetCents === null || cushionCents === null) return go(1);
    const name = householdName.trim();
    setBusy(true);
    setError(null);
    try {
      // Everyone saves, including the person still being edited.
      createdId.current = await saveOnboarding(
        sb,
        {
          name,
          people: rows.map((r) => ({
            name: r.name.trim(),
            age: Number(r.age),
            diet: r.diet,
            appetite: r.appetite,
            dislikes: [],
            allergies: r.allergies,
          })),
          budgetCents,
          cushionCents,
        },
        createdId.current,
        progress.current,
      );
      if (!stores) return finish();
      setBusy(false);
      go(3);
    } catch {
      setBusy(false);
      setError("We couldn’t save that. Check the details and try again.");
    }
  }

  async function chooseStore(s: StoreChoice) {
    if (!createdId.current) throw new Error("no household");
    await updateHousehold(sb, createdId.current, { kroger_location_id: s.id, kroger_location_name: s.name });
    finish();
  }

  const words = {
    1: { title: "Set up", about: "Tell us who’s eating and what you like to spend. You can change it any time." },
    2: { title: "Any allergies?", about: "Basket warns you before a dinner or a product goes on your week." },
    3: { title: "Where do you shop?", about: "This gives your list real products and prices." },
  }[step];

  return (
    <>
      <div ref={top} tabIndex={-1} className="outline-none">
        <header data-bk-header className="bk-gutter pb-2 pt-[var(--bk-title-top)]">
          <div className="flex min-h-11 items-center gap-1">
            {step > 1 && <IconButton icon={ChevronLeft} size={26} label="Back" className="-ml-2.5" disabled={busy} onClick={() => go(step === 3 ? 2 : 1)} />}
            <p className="text-small text-ink-soft">
              Setup, step {step} of {stores ? 3 : 2}
            </p>
          </div>
          <h1 className="font-display text-display text-ink">{words.title}</h1>
          <p className="text-body text-ink-soft">{words.about}</p>
        </header>
      </div>
      {step === 2 && (
        <AllergyStep
          people={rows.map((r) => ({ key: r.key, label: Number(r.age) < 18 ? `${r.name.trim()}, ${Number(r.age)}` : r.name.trim(), allergies: r.allergies }))}
          onChange={(key, allergies) => patch(key, { allergies })}
          onNext={() => void save()}
          busy={busy}
          error={error}
        />
      )}
      {step === 3 && <StoreStep onChoose={chooseStore} onSkip={finish} />}
    <form onSubmit={toAllergies} hidden={step !== 1} className={step === 1 ? "flex flex-1 flex-col" : undefined}>
      <div className="bk-gutter mt-2 flex flex-1 flex-col gap-6 pb-6">
        <TextField
          label="Household name"
          required
          maxLength={80}
          value={householdName}
          onChange={(e) => setHouseholdName(e.target.value)}
        />

        <section aria-label="Who’s eating" className="flex flex-col gap-3">
          <h2 className="font-display text-title text-ink">Who’s eating</h2>
          <div className="flex flex-col divide-y divide-line">
            {rows.map((r, i) =>
              r.key === open ? (
                <fieldset
                  key={r.key}
                  ref={editor}
                  className="grid min-w-0 gap-3 rounded-md bg-surface p-3"
                >
                  <legend className="px-1 text-small font-semibold text-ink-soft">Person {i + 1}</legend>
                  <TextField
                    label="Name"
                    required
                    autoFocus={focusKey === r.key}
                    value={r.name}
                    onChange={(e) => patch(r.key, { name: e.target.value })}
                  />
                  <div className="grid grid-cols-[repeat(auto-fit,minmax(max(8rem,34%),1fr))] gap-3">
                    <TextField
                      label="Age"
                      required
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={120}
                      step={1}
                      value={r.age}
                      onChange={(e) => patch(r.key, { age: e.target.value })}
                    />
                    <SelectField
                      label="Diet"
                      value={r.diet}
                      onChange={(e) => patch(r.key, { diet: e.target.value as Diet })}
                    >
                      {DIETS.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.label}
                        </option>
                      ))}
                    </SelectField>
                  </div>
                  <div>
                    <span aria-hidden="true" className="mb-1 block text-small text-ink-soft">Appetite</span>
                    <Segmented
                      label="Appetite"
                      options={APPETITES}
                      value={APPETITES.find((a) => a.value === r.appetite)?.id ?? "typical"}
                      onChange={(id) =>
                        patch(r.key, { appetite: APPETITES.find((a) => a.id === id)?.value ?? 1 })
                      }
                    />
                  </div>
                  {rows.length > 1 && (
                    <Button variant="ghost" className="justify-self-start" onClick={() => removePerson(r.key)}>
                      Remove person {i + 1}
                    </Button>
                  )}
                </fieldset>
              ) : (
                <PersonRow
                  key={r.key}
                  person={{
                    id: String(r.key),
                    name: r.name,
                    age: Number(r.age),
                    diet: r.diet,
                    appetite: r.appetite,
                    dislikes: [],
                    allergies: r.allergies,
                  }}
                  expanded={false}
                  onClick={() => reopen(r.key)}
                />
              ),
            )}
          </div>
          <div ref={addButton} className="self-start">
            <Button variant="ghost" onClick={addPerson}>
              + Add person
            </Button>
          </div>
        </section>

        <section aria-label="Budget" className="grid grid-cols-[repeat(auto-fit,minmax(max(8rem,34%),1fr))] gap-2">
          <TextField
            label="Weekly budget target"
            inputMode="decimal"
            value={budget}
            error={budgetError ?? undefined}
            onChange={(e) => {
              setBudget(e.target.value);
              setBudgetError(null);
            }}
          />
          <TextField
            label="Wiggle room"
            inputMode="decimal"
            value={cushion}
            error={cushionError ?? undefined}
            onChange={(e) => {
              setCushion(e.target.value);
              setCushionError(null);
            }}
          />
        </section>

        {error && step === 1 && <ErrorBanner message={error} />}
      </div>
      <div className={barBottom}>
        <Button type="submit" variant="main">
          Next
        </Button>
      </div>
    </form>
    </>
  );
}

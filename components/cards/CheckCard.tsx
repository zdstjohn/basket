"use client";

import { useMemo, useRef, useState, type ReactElement } from "react";
import { ChevronLeft } from "lucide-react";
import { IngredientEditor } from "@/components/add-meal/IngredientEditor";
import { draftFlags } from "@/components/add-meal/RecipePage";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { Button, IconButton } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { Qty } from "@/components/ui/Qty";
import { Stepper } from "@/components/ui/Stepper";
import { ErrorBanner } from "@/components/ui/states";
import { cardDraft, MAX_FROM, unanswered, writtenWords, type Answers, type CardRead } from "@/lib/cards/card";
import { createBrowserClient } from "@/lib/db/client";
import { saveMeal } from "@/lib/db/queries/meals";
import type { Household } from "@/lib/db/rows";
import type { IngredientLine, Person } from "@/lib/domain/types";
import { isVague, quantityOrCount } from "@/lib/domain/units";
import { uploadCardPhotos } from "@/lib/photos/upload";
import { barBottom, quietLink, textAction } from "@/lib/ui";
import { formatMinutes } from "@/lib/week/format";
import { CardPage, CardSheet } from "./CardSheet";
import { LineAsk } from "./LineAsk";
import type { Page } from "./LineCrop";

/** What was read, beside the card. Every line in doubt is asked about first, and nothing is saved until all of them are answered. */
export function CheckCard({
  household,
  read,
  byHand,
  pages,
  people,
  peopleFailed,
  onRetryPeople,
  onBack,
  onSaved,
}: {
  household: Household;
  read: CardRead;
  /** Typed beside its photos: nothing was read, so the name and the ingredients open ready to fill in. */
  byHand: boolean;
  pages: Page[];
  people: Person[] | null;
  peopleFailed: boolean;
  onRetryPeople: () => void;
  onBack: () => void;
  onSaved: (mealId: string) => void;
}): ReactElement {
  const sb = useMemo(() => createBrowserClient(), []);
  const [name, setName] = useState(read.name);
  const [from, setFrom] = useState(read.from ?? "");
  const [servings, setServings] = useState(read.servings);
  const [changing, setChanging] = useState(byHand || read.name === "");
  const [answers, setAnswers] = useState<Answers>({});
  // Once edited by hand, these are the ingredients, whatever the answers above them say.
  const [lines, setLines] = useState<IngredientLine[] | null>(null);
  const [editing, setEditing] = useState(byHand);
  const [cardOpen, setCardOpen] = useState(false);
  const [shown, setShown] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Photos already up are not sent twice when the save after them is tried again.
  const uploaded = useRef<string[] | null>(null);

  const now = useMemo(() => ({ ...read, name, servings }), [read, name, servings]);
  const asks = read.items.filter((i) => i.ask);
  const left = unanswered(read, answers).length;
  const draft = useMemo(() => cardDraft(now, answers, lines), [now, answers, lines]);
  // The card's own words are checked too, so a line still in doubt can warn as well.
  const flags = people ? draftFlags(draft, people, lines ? [] : writtenWords(read)) : [];
  const srcs = useMemo(() => pages.map((p) => p.url), [pages]);
  const waiting =
    left > 0
      ? `${left} ${left === 1 ? "line" : "lines"} left to check`
      : editing
        ? "Tap Done to keep your changes."
        : name.trim() === ""
          ? "Give it a name first."
          : draft.ingredients.length === 0
            ? "Add at least one ingredient."
            : null;

  async function save() {
    if (saving || waiting || !people) return;
    setSaving(true);
    setError(null);
    try {
      uploaded.current ??= await uploadCardPhotos(sb, household.id, pages.map((p) => p.blob));
      const meal = await saveMeal(sb, household.id, { ...draft, isFavorite: true, card: { paths: uploaded.current, from, note: read.note } });
      onSaved(meal.id);
    } catch {
      setError("We couldn’t save that. Nothing is lost, so try again.");
      setSaving(false);
    }
  }

  const page = pages[Math.min(shown, pages.length - 1)];
  return (
    <section data-split={pages.length > 0 ? "" : undefined} aria-label="Check the recipe" className="flex flex-1 flex-col">
      {page && (
        <>
          {/* A phone: the top of the card, and the whole of it a tap away. */}
          <div className="relative h-[21svh] min-h-36 overflow-hidden bg-sunk wide:hidden">
            {/* eslint-disable-next-line @next/next/no-img-element -- the person's own photo, a local blob */}
            <img src={pages[0].url} alt="" className="size-full object-cover object-top" />
            <IconButton onPhoto icon={ChevronLeft} size={22} label="Back to the photos" onClick={onBack} className="absolute left-4 top-[calc(var(--bk-safe-top)+8px)]" />
          </div>
          {/* A laptop or a propped iPad: the card stays beside what was read. */}
          <aside aria-label="The card" className="hidden bg-sunk wide:fixed wide:inset-y-0 wide:left-0 wide:flex wide:w-[47vw] wide:flex-col wide:justify-center wide:gap-3 wide:overflow-y-auto">
            <IconButton onPhoto icon={ChevronLeft} size={22} label="Back to the photos" onClick={onBack} className="absolute left-6 top-6 z-10" />
            <CardPage key={page.url} src={page.url} label={`Page ${shown + 1}`} />
            {pages.length > 1 && (
              <div className="flex justify-center gap-3">
                {pages.map((p, i) => (
                  <button key={p.url} type="button" aria-label={`Show page ${i + 1}`} aria-pressed={i === shown} onClick={() => setShown(i)} className={`rounded-sm bk-press ${i === shown ? "ring-2 ring-accent ring-offset-2 ring-offset-sunk" : ""}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- the person's own photo, a local blob */}
                    <img src={p.url} alt="" className="h-16 w-24 rounded-sm object-cover" />
                  </button>
                ))}
              </div>
            )}
          </aside>
        </>
      )}

      <div className="bk-gutter flex flex-col gap-4 pb-6 pt-3">
        {changing ? (
          <div className="flex flex-col gap-3">
            <h1 className="sr-only">Check the recipe</h1>
            <TextField label="What’s it called?" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoComplete="off" />
            <TextField label="Who is it from? Optional" value={from} onChange={(e) => setFrom(e.target.value)} maxLength={MAX_FROM} autoComplete="off" />
            <div className="flex items-center justify-between gap-3">
              <span className="text-body text-ink">Feeds</span>
              <Stepper value={servings} min={1} max={24} onChange={setServings} fewerLabel="Feeds fewer" moreLabel="Feeds more" />
            </div>
            {name.trim() !== "" && !byHand && (
              <button type="button" className={`${textAction} self-start`} onClick={() => setChanging(false)}>
                Done
              </button>
            )}
          </div>
        ) : (
          <div>
            <h1 className="break-words font-display text-display text-ink">{name}</h1>
            <p className="mt-1 text-small text-ink-soft">
              {[from.trim() && `From ${from.trim()}`, draft.totalMinutes && formatMinutes(draft.totalMinutes)].filter(Boolean).join(", ")}
            </p>
            <div className="flex items-center justify-between gap-3">
              <p className="min-w-0 text-small text-ink-soft">
                <strong className="font-semibold text-ink">Feeds {servings}.</strong>
                {!read.servingsWritten && servings === read.servings && " Our guess, the card doesn’t say."}
              </p>
              <button type="button" className={`${textAction} shrink-0`} onClick={() => setChanging(true)}>
                Change
                <span className="sr-only"> the name, who it’s from or how many it feeds</span>
              </button>
            </div>
          </div>
        )}

        <AllergyBox flags={flags} people={people ?? []} className="" />

        {asks.length > 0 && !lines && (
          <section aria-labelledby="to-check">
            <div className="flex items-center justify-between gap-3">
              <h2 id="to-check" className="font-display text-title text-ink">
                {asks.length} {asks.length === 1 ? "line" : "lines"} to check
              </h2>
              <SeeCard onOpen={() => setCardOpen(true)} />
            </div>
            <ul className="mt-2 grid items-start gap-3 min-[1280px]:grid-cols-2">
              {asks.map((item) => (
                <LineAsk key={item.id} item={item} page={pages[item.page]} answer={answers[item.id]} onAnswer={(a) => setAnswers((all) => ({ ...all, [item.id]: a }))} />
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="card-needs">
          <div className="flex items-center justify-between gap-3">
            <h2 id="card-needs" className="font-display text-title text-ink">
              What you need
            </h2>
            {(asks.length === 0 || lines) && <SeeCard onOpen={() => setCardOpen(true)} />}
          </div>
          {editing ? (
            <IngredientEditor
              lines={draft.ingredients}
              servings={servings}
              onDone={(edited) => {
                setLines(edited);
                setEditing(false);
              }}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <>
              <ul className="mt-1 grid grid-cols-[minmax(3.75rem,auto)_minmax(0,1fr)] gap-x-3 divide-y divide-line border-b border-line">
                {draft.ingredients.map((l, i) => (
                  <li key={`${l.canonical}|${i}`} className="col-span-2 grid grid-cols-subgrid items-baseline py-2 text-body text-ink">
                    <span className="bk-price max-w-32 font-bold">
                      <Amount line={l} />
                    </span>
                    <span className="min-w-0 break-words">
                      {l.canonical}
                      {l.note && <span className="text-ink-soft">, {l.note}</span>}
                    </span>
                  </li>
                ))}
              </ul>
              {/* Editing takes over the whole list, so it waits until no line is still in doubt. */}
              {left === 0 && (
                <button type="button" onClick={() => setEditing(true)} className={`${quietLink} mt-1`}>
                  Edit ingredients
                </button>
              )}
            </>
          )}
        </section>

        {draft.steps && draft.steps.length > 0 && (
          <section aria-labelledby="card-steps">
            <h2 id="card-steps" className="font-display text-title text-ink">
              How to make it
            </h2>
            <ol className="mt-1 divide-y divide-line">
              {draft.steps.map((s, i) => (
                <li key={i} className="flex gap-3 py-2 text-body text-ink">
                  <span className="bk-price w-6 shrink-0 font-bold">{i + 1}</span>
                  <span className="min-w-0 break-words">{s}</span>
                </li>
              ))}
            </ol>
          </section>
        )}
        {read.note && <p className="break-words text-body text-ink">“{read.note}”</p>}
        {peopleFailed && <ErrorBanner message="Couldn’t check allergies. Try again." actionLabel="Retry" onAction={onRetryPeople} />}
        {error && <ErrorBanner message={error} />}
      </div>

      <div className={`${barBottom} mt-auto`}>
        <p role="status" className="text-center text-small text-ink">
          {waiting && <span className="mb-2 block">{waiting}</span>}
        </p>
        <Button variant="main" disabled={!!waiting || !people} busy={saving} busyLabel="Saving…" onClick={() => void save()}>
          Save the recipe
        </Button>
      </div>
      {cardOpen && <CardSheet srcs={srcs} from={from.trim() || null} onClose={() => setCardOpen(false)} />}
    </section>
  );
}

/** The amount as the card has it: "2 tbsp", not worked out for the family yet. */
function Amount({ line }: { line: IngredientLine }): ReactElement {
  const q = quantityOrCount(line.amount, line.unit);
  return isVague(q) && line.amount === 1 ? <>{line.unit}</> : <Qty q={q} />;
}

/** Beside the card itself (a laptop) there is nothing to open. */
function SeeCard({ onOpen }: { onOpen: () => void }): ReactElement {
  return (
    <button type="button" className={`${textAction} shrink-0 wide:hidden`} onClick={onOpen}>
      See the card
    </button>
  );
}

"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Bookmark, ChevronRight, X } from "lucide-react";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { CookDoubleRow } from "@/components/leftovers/CookDoubleRow";
import { leftoverFailure } from "@/components/leftovers/errors";
import { NightPicker } from "@/components/leftovers/NightPicker";
import { DislikeBox } from "@/components/flags/DislikeBox";
import { MealFacts } from "@/components/MealFacts";
import { MealFactsSheet, type FactsPatch } from "@/components/MealFactsSheet";
import { Sheet, useSheetClose } from "@/components/Sheet";
import { Button, IconButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { Qty } from "@/components/ui/Qty";
import { Switch } from "@/components/ui/Switch";
import { ErrorBanner } from "@/components/ui/states";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { VerdictSheet } from "@/components/verdicts/VerdictSheet";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AllergySwapError, setMealFacts, setMealPhoto, setPersonChanges, toFacts, toMeal, updateMeal } from "@/lib/db/queries/meals";
import { listVerdicts, saveVerdict } from "@/lib/db/queries/verdicts";
import { cookDouble, DinnerGoneError, setWeekMeal, usualAmount } from "@/lib/db/queries/weeks";
import type { MealRow, WeekMeal } from "@/lib/db/rows";
import type { Database } from "@/lib/db/types";
import { flagAmount, mealFlags } from "@/lib/domain/flags";
import { cookState, defaultChoice, doubleServings, nightChoices } from "@/lib/domain/leftovers";
import { householdServings } from "@/lib/domain/portions";
import { scaleMeal } from "@/lib/domain/scaling";
import type { Person, PersonChange } from "@/lib/domain/types";
import { latestAnswer, verdictWords, type Verdict, type Vote } from "@/lib/domain/verdicts";
import type { Day } from "@/lib/domain/weeks";
import { photoVerdict } from "@/lib/photos/verdict";
import { resizeForUpload, uploadMealPhoto } from "@/lib/photos/upload";
import { siteName } from "@/lib/recipes/sites";
import { servingsText } from "@/lib/text/typography";
import { ghostButton, quietLink } from "@/lib/ui";
import { dayName } from "@/lib/week/format";
import { swapDoubleLine, takeOffNote } from "@/lib/week/leftover-copy";
import { dayNote } from "@/lib/week/note";

type MealsUpdate = Database["public"]["Tables"]["meals"]["Update"];
// TODO(Task 1): `is_regular` lands in lib/db/types.ts with migration 0021. Until then it is read and written through
// these two narrow helpers: a row without the column reads as not a regular, and the write fails (and is said) on a
// database without it. Once Task 1 is in, `meal.is_regular` and `updateMeal(sb, id, { is_regular })` replace them.
const isRegular = (meal: MealRow): boolean => (meal as MealRow & { is_regular?: unknown }).is_regular === true;
const regularPatch = (on: boolean): MealsUpdate => {
  const patch: MealsUpdate & { is_regular: boolean } = { is_regular: on };
  return patch;
};

/** A planned dinner opened from the week: photo, link to the recipe, leftovers, favorite, take it off. */
export function MealSheet({
  sb,
  householdId,
  meal,
  weekMeal,
  day,
  photo,
  people,
  nights,
  mealNames,
  weekDays,
  busyDays,
  onClose,
  onNotice,
  onChanged,
  enter = "slide",
  onGrownClose,
}: {
  sb: SupabaseClient<Database>;
  householdId: string;
  meal: MealRow;
  weekMeal: WeekMeal;
  day: Day;
  photo: string | null;
  people: Person[];
  nights: WeekMeal[];
  mealNames: Record<string, string>;
  weekDays: Day[];
  busyDays: Day[];
  onClose: () => void;
  /** A line for the week to show once this sheet is gone (e.g. the dinner vanished). */
  onNotice?: (text: string) => void;
  onChanged: () => Promise<void>;
  /** "none" when the photo grew into the sheet (a view transition), so the sheet does not also slide. */
  enter?: "slide" | "none";
  /** Set when the photo grew in: Close then shrinks it back into its tile instead of sliding the sheet down. */
  onGrownClose?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; retry: (() => void) | null } | null>(null);
  // A photo too small to be a hero is shown as a tile in the gutter; a width we already know decides it before any request.
  const [demoted, setDemoted] = useState(false);
  // How the family answered the last time they ate this (all dates). A failed read just leaves the line out.
  const [last, setLast] = useState<Verdict | null>(null);
  const [changing, setChanging] = useState(false);
  const [editingFacts, setEditingFacts] = useState(false);
  useEffect(() => {
    let alive = true;
    listVerdicts(sb, householdId, { mealId: meal.id })
      .then((all) => {
        if (alive) setLast(latestAnswer(all, meal.id));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [sb, householdId, meal.id]);
  const lastWords = last ? verdictWords(last) : null;

  async function changeAnswer(votes: Record<string, Vote>) {
    if (!last) return;
    await saveVerdict(sb, householdId, { mealId: meal.id, date: last.eatenOn }, votes);
    setLast({ ...last, status: "answered", votes });
  }
  const base = householdServings(people);
  const override = weekMeal.servings_override === null ? null : Number(weekMeal.servings_override);
  const online = !useOffline();
  const [view, setView] = useState<"main" | "pick">("main");
  // Focus goes back to the button that opened the picker (Cook double, or Change once it is doubled).
  const opener = useRef<HTMLButtonElement>(null);
  const wasPicking = useRef(false);
  useEffect(() => {
    if (view === "pick") wasPicking.current = true;
    else if (wasPicking.current) {
      wasPicking.current = false;
      opener.current?.focus();
    }
  }, [view]);
  const state = cookState(weekMeal, nights, base);
  const leftoverNight = state.kind === "double" ? state.night : null;
  const domainMeal = toMeal(meal);
  const flags = people.length === 0 ? [] : mealFlags(domainMeal, people);
  const asTile = demoted || photoVerdict("hero", meal.photo_width) === "demote";
  const target = override ?? base;
  const scaled = people.length === 0 ? [] : scaleMeal(domainMeal, people, override ?? undefined);
  const facts = toFacts(meal);
  const source = siteName(meal.source_url);
  const credit = !meal.photo_path && meal.photo_url ? meal.photo_credit : null;
  // "A regular" flips at once; a failed save snaps it back to what the meal says.
  const saved = isRegular(meal);
  const [regular, setRegular] = useState(saved);
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    // The meal changed (a reload, or the other phone): the switch follows it.
    setSeen(saved);
    setRegular(saved);
  }
  const regularNote = useId();

  async function run(action: () => Promise<void>, failure: string) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (e) {
      // A swap refused for an allergy says why, with no Try again: it would only be refused again.
      setError(
        e instanceof AllergySwapError
          ? { message: e.message, retry: null }
          : { message: failure, retry: () => void run(action, failure) },
      );
    } finally {
      setBusy(false);
    }
  }

  const changePhoto = (file: File | undefined) =>
    file &&
    run(async () => {
      const blob = await resizeForUpload(file);
      const path = await uploadMealPhoto(sb, householdId, meal.id, blob);
      await setMealPhoto(sb, meal.id, { path });
    }, "We couldn’t save that photo. Try again.");

  const choices = nightChoices({ cookDay: day, slot: weekMeal.slot, weekDays, rows: nights, busy: busyDays, cookId: weekMeal.id });
  const takenNames: Record<string, string> = {};
  for (const c of choices) if (c.taken === "dinner" && c.takenMealId) takenNames[c.day] = mealNames[c.takenMealId] ?? "A dinner";
  const [pickError, setPickError] = useState<string | null>(null);

  /** Runs a leftovers change from the picker; on success the sheet goes back to the main view (the done box is the confirmation). */
  async function changeLeftovers(action: () => Promise<void>, picked: Day | null) {
    setBusy(true);
    setPickError(null);
    try {
      await action();
      await onChanged();
      setView("main");
    } catch (e) {
      // The other phone may have changed the week: rebuild the choices from fresh rows.
      await onChanged().catch(() => undefined);
      if (e instanceof DinnerGoneError) {
        onNotice?.(e.message);
        onClose();
        return;
      }
      setPickError(leftoverFailure(e, picked, "We couldn’t change that. Try again."));
    } finally {
      setBusy(false);
    }
  }

  // A failed save throws, so the sheet says so and stays open. A failed reload after it does not: the save held,
  // so the sheet closes and the week shows its own "Couldn’t load this week." (realtime also brings the change).
  async function saveFacts(patch: FactsPatch) {
    await setMealFacts(sb, meal.id, patch);
    await onChanged().catch(() => {});
  }

  // Leave out or swap saves at once, so a favorite remembers it.
  const saveChanges = (next: PersonChange[]) =>
    run(async () => void (await setPersonChanges(sb, meal.id, next)), "We couldn’t change that. Try again.");

  if (view === "pick") {
    return (
      <Sheet label={meal.name} enter={enter} onClose={onClose}>
        <NightPicker
          mode="cook"
          mealName={meal.name}
          cookDay={day}
          choices={choices}
          takenNames={takenNames}
          swapLine={swapDoubleLine(domainMeal, people)}
          flags={flags}
          people={people}
          initial={defaultChoice(choices)}
          busy={busy}
          error={pickError}
          showUsual={state.kind !== "usual"}
          onConfirm={(picked) => void changeLeftovers(() => cookDouble(sb, weekMeal, doubleServings(base), picked), picked)}
          onUsual={() => void changeLeftovers(() => usualAmount(sb, weekMeal), null)}
          onBack={() => {
            setPickError(null);
            setView("main");
          }}
        />
      </Sheet>
    );
  }

  return (
    <Sheet label={meal.name} enter={enter} onClose={onClose}>
      <div className="relative">
        <div data-sheet-photo className={asTile ? "mx-4 mt-2 overflow-hidden rounded-lg" : "overflow-hidden rounded-t-lg"}>
          <Photo
            src={photo}
            name={meal.name}
            crop={asTile ? "tile" : "hero"}
            preview={meal.photo_preview}
            width={meal.photo_width}
            priority
            onDemote={() => setDemoted(true)}
            className={asTile ? "rounded-lg" : ""}
          />
        </div>
        <CloseButton onGrownClose={onGrownClose} className={asTile ? "right-6 top-4" : "right-2 top-2"} />
      </div>

      <div className="flex flex-col gap-3 px-4 pb-6 pt-3">
        <div>
          <h2 className="break-words font-display text-title text-ink">{meal.name}</h2>
          {credit && <p className="text-label text-ink-soft">Photo: {credit}</p>}
        </div>

        <p className="text-small text-ink">{dayNote(domainMeal, people, override, meal.source_url, state.kind === "double")}</p>
        <AllergyBox flags={flags} people={people} className="" />
        {flags.filter((f) => f.kind === "dislike").map((f) => (
          <DislikeBox
            key={f.food}
            flag={f}
            people={people}
            amount={flagAmount(domainMeal, f)}
            changes={domainMeal.personChanges ?? []}
            onChange={saveChanges}
            mealName={meal.name}
            meal={domainMeal}
            className=""
          />
        ))}
        <MealFacts mealId={meal.id} facts={facts} source={source} onEdit={() => setEditingFacts(true)} />
        {last && lastWords && (
          <div className="flex items-center justify-between gap-3">
            <p data-testid="last-time" className="min-w-0 text-small text-ink-soft">
              Last time: {lastWords}
            </p>
            <Button variant="ghost" className="shrink-0" onClick={() => setChanging(true)}>
              Change
            </Button>
          </div>
        )}
        {meal.source_url && (
          <a href={meal.source_url} target="_blank" rel="noopener noreferrer" className={`${quietLink} self-start`}>
            Open the full recipe
            <Icon icon={ChevronRight} size={18} />
          </a>
        )}

        <div className="flex items-center justify-between gap-3" data-testid="regular-row">
          <div className="min-w-0">
            <p className="text-small font-semibold text-ink">A regular</p>
            <p id={regularNote} className="text-small text-ink-soft">
              Fine to plan every week.
            </p>
          </div>
          <Switch
            checked={regular}
            label="A regular"
            describedBy={regularNote}
            onChange={(on) => {
              // One save at a time (M10); a failed save snaps back to what was showing before this tap.
              if (busy) return;
              setRegular(on);
              void run(async () => {
                setRegular(on);
                try {
                  await updateMeal(sb, meal.id, regularPatch(on));
                } catch (e) {
                  setRegular(!on);
                  throw e;
                }
              }, "That didn’t save. Try again.");
            }}
          />
        </div>

        {scaled.length > 0 && (
          <section aria-label="Ingredients" className="flex flex-col gap-1">
            <h3 className="text-heading text-ink">Ingredients</h3>
            <p className="text-small text-ink-soft">Scaled to {servingsText(target)}</p>
            <ul className="divide-y divide-line">
              {scaled.map((line, i) => (
                <li key={`${line.canonical}|${i}`} className="flex min-h-11 items-center justify-between gap-3 py-2">
                  <span className="min-w-0 break-words text-body text-ink">{line.canonical}</span>
                  <span className="bk-price shrink-0 text-body text-ink">
                    <Qty q={line.qty} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <CookDoubleRow state={state} disabled={busy || base <= 0} offline={!online} buttonRef={opener} onOpen={() => setView("pick")} />

        <label className={`${ghostButton} bk-focus-within cursor-pointer`}>
          Change photo
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label="Change photo"
            disabled={busy}
            onChange={(e) => {
              void changePhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() =>
            void run(async () => void (await updateMeal(sb, meal.id, { is_favorite: !meal.is_favorite })), "We couldn’t change that. Try again.")
          }
        >
          <Icon icon={Bookmark} size={18} />
          {meal.is_favorite ? "Remove from favorites" : "Save as a favorite"}
        </Button>
        <div className="flex flex-col gap-1">
          {takeOffNote(leftoverNight) && <p className="text-small text-ink-soft">{takeOffNote(leftoverNight)}</p>}
          <Button
            variant="danger"
            disabled={busy || !online}
            onClick={() =>
              void run(async () => {
                await setWeekMeal(sb, weekMeal.week_id, day, weekMeal.slot, null);
                onClose();
              }, "We couldn’t take that off. Try again.")
            }
          >
            Take off {dayName(day)}
          </Button>
        </div>
        {error && <ErrorBanner message={error.message} actionLabel="Try again" onAction={error.retry ?? undefined} />}
      </div>
      {editingFacts && (
        <MealFactsSheet mealName={meal.name} facts={facts} source={source} onSave={saveFacts} onClose={() => setEditingFacts(false)} />
      )}
      {changing && last && (
        <VerdictSheet mealName={meal.name} people={people} initial={last.votes} onSave={changeAnswer} onClose={() => setChanging(false)} />
      )}
    </Sheet>
  );
}

/** The Close button over the photo's top-right corner. It lives inside the Sheet so it can use the sheet's own exit. */
function CloseButton({ onGrownClose, className }: { onGrownClose?: () => void; className: string }) {
  const close = useSheetClose();
  return (
    <IconButton
      icon={X}
      label="Close"
      onClick={onGrownClose ?? close}
      className={`absolute bg-[rgb(var(--bk-scrim)/0.6)] text-on-photo ${className}`}
    />
  );
}

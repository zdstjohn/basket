"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight } from "lucide-react";
import { useSayWeek } from "@/components/week/WeekScope";
import { useWeekHref } from "@/components/useWeekPick";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { CardSheet } from "@/components/cards/CardSheet";
import { CookDoubleRow } from "@/components/leftovers/CookDoubleRow";
import { leftoverFailure } from "@/components/leftovers/errors";
import { NightPicker } from "@/components/leftovers/NightPicker";
import { DislikeBox } from "@/components/flags/DislikeBox";
import { StartCooking } from "@/components/cook/StartCooking";
import { MealFacts } from "@/components/MealFacts";
import { MealFactsSheet, type FactsPatch } from "@/components/MealFactsSheet";
import { AheadLine } from "@/components/prep/AheadLine";
import { AddSides } from "@/components/sides/AddSides";
import { SidesSection } from "@/components/sides/SidesSection";
import { Sheet, useSheetClose } from "@/components/Sheet";
import { MoveNight } from "@/components/week/MoveNight";
import { Button, ButtonLink, IconButton } from "@/components/ui/Button";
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
import { removeSide } from "@/lib/db/queries/sides";
import { cookDouble, DinnerGoneError, moveDinner, setWeekMeal, usualAmount } from "@/lib/db/queries/weeks";
import type { MealRow, WeekMeal } from "@/lib/db/rows";
import type { Database } from "@/lib/db/types";
import { flagAmount, mealFlags } from "@/lib/domain/flags";
import { cookState, defaultChoice, doubleServings, moveChoices, nightChoices } from "@/lib/domain/leftovers";
import { householdServings } from "@/lib/domain/portions";
import type { Side } from "@/lib/domain/sides";
import { scaleMeal } from "@/lib/domain/scaling";
import { roundUpCount } from "@/lib/domain/units";
import type { Person, PersonChange } from "@/lib/domain/types";
import { latestAnswer, verdictWords, type Verdict, type Vote } from "@/lib/domain/verdicts";
import type { Day } from "@/lib/domain/weeks";
import { photoVerdict } from "@/lib/photos/verdict";
import { resizeForUpload, uploadMealPhoto } from "@/lib/photos/upload";
import { siteName } from "@/lib/recipes/sites";
import { servingsText } from "@/lib/text/typography";
import { ghostButton, quietLink, softButton, textAction } from "@/lib/ui";
import { dinnerLine } from "@/lib/week/cover";
import { dayName } from "@/lib/week/format";
import { OFFLINE_LINE, swapDoubleLine, takeOffNote } from "@/lib/week/leftover-copy";
import { dayNote } from "@/lib/week/note";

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
  sides = [],
  photos = {},
  mealNames,
  weekDays,
  busyDays,
  tonight = null,
  dinnerTime,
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
  /** What goes beside this dinner, with its meals. */
  sides?: { side: Side; meal: MealRow }[];
  photos?: Record<string, string | null>;
  mealNames: Record<string, string>;
  weekDays: Day[];
  busyDays: Day[];
  /** Tonight, while it is in this week: a dinner never moves to a night gone by. */
  tonight?: Day | null;
  /** The household's dinner time as "HH:MM" (dinnerClock). */
  dinnerTime: string;
  onClose: () => void;
  /** A line for the week to show once this sheet is gone (e.g. the dinner vanished). */
  onNotice?: (text: string) => void;
  onChanged: () => Promise<void>;
  /** "none" when the photo grew into the sheet (a view transition), so the sheet does not also slide. */
  enter?: "slide" | "none";
  /** Set when the photo grew in: Close then shrinks it back into its tile instead of sliding the sheet down. */
  onGrownClose?: () => void;
}) {
  const weekHref = useWeekHref();
  const sayWeek = useSayWeek();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; retry: (() => void) | null } | null>(null);
  // A photo too small to be a hero is shown as a tile in the gutter; a width we already know decides it before any request.
  const [demoted, setDemoted] = useState(false);
  // How the family answered the last time they ate this (all dates). A failed read just leaves the line out.
  const [last, setLast] = useState<Verdict | null>(null);
  const [changing, setChanging] = useState(false);
  const [card, setCard] = useState(false);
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
  const [view, setView] = useState<"main" | "pick" | "move" | "sides">("main");
  // Focus goes back to the button that opened the picker (Cook double, or Change once it is doubled).
  const opener = useRef<HTMLButtonElement>(null);
  const mover = useRef<HTMLButtonElement>(null);
  const sider = useRef<HTMLButtonElement>(null);
  const wasPicking = useRef<"pick" | "move" | "sides" | null>(null);
  useEffect(() => {
    if (view !== "main") wasPicking.current = view;
    else if (wasPicking.current) {
      ({ move: mover, pick: opener, sides: sider }[wasPicking.current]).current?.focus();
      wasPicking.current = null;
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
  const saved = meal.is_regular;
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

  async function moveTo(to: Day) {
    setBusy(true);
    setPickError(null);
    try {
      await moveDinner(sb, weekMeal.id, to);
    } catch (e) {
      await onChanged().catch(() => undefined);
      if (e instanceof DinnerGoneError) {
        onNotice?.(e.message);
        onClose();
        return;
      }
      setPickError(leftoverFailure(e, to, "We couldn’t move that. Try again."));
      setBusy(false);
      return;
    }
    // It moved: the week says so, and shows its own error if the reload after it fails.
    onNotice?.(`Moved ${meal.name} to ${dayName(to)}.`);
    onClose();
    await onChanged().catch(() => undefined);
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

  if (view === "move") {
    return (
      <Sheet label={meal.name} enter={enter} onClose={onClose}>
        <MoveNight
          mealName={meal.name}
          day={day}
          choices={moveChoices({ row: weekMeal, weekDays, rows: nights, busy: busyDays, from: tonight })}
          takenNames={mealNames}
          busy={busy}
          error={pickError}
          onMove={(to) => void moveTo(to)}
          onBack={() => {
            setPickError(null);
            setView("main");
          }}
        />
      </Sheet>
    );
  }

  if (view === "sides") {
    return (
      <Sheet label={`Add a side to ${meal.name}`} enter="none" full onClose={onClose}>
        <AddSides
          sb={sb}
          householdId={householdId}
          nightId={weekMeal.id}
          dinner={meal}
          people={people}
          beside={sides.map((s) => s.meal)}
          searchHref={(q) => weekHref(`/week/add?${new URLSearchParams({ day, slot: weekMeal.slot, side: weekMeal.id, q, run: "1" })}`)}
          onBack={() => setView("main")}
          onAdded={async () => {
            await onChanged();
            setView("main");
          }}
          onGone={(message) => {
            onNotice?.(message);
            onClose();
            void onChanged().catch(() => undefined);
          }}
        />
      </Sheet>
    );
  }

  const usual = state.kind === "usual";
  return (
    <Sheet label={meal.name} enter={enter} full onClose={onClose} onPulled={onGrownClose} footer={<StartCooking mealId={meal.id} nightId={weekMeal.id} sideIds={sides.map((s) => s.meal.id)} dinnerTime={dinnerTime} />}>
      <div className="relative">
        <div data-sheet-photo className={asTile ? "mx-4 mt-[calc(var(--bk-safe-top)+64px)] overflow-hidden rounded-md md:mt-16" : "overflow-hidden"}>
          <Photo
            src={photo}
            name={meal.name}
            crop={asTile ? "tile" : "hero"}
            preview={meal.photo_preview}
            width={meal.photo_width}
            priority
            onDemote={() => setDemoted(true)}
            className={asTile ? "rounded-md" : "max-md:aspect-auto! max-md:h-[33.2svh] max-md:min-h-52"}
          />
        </div>
        <div className="absolute inset-x-4 top-[calc(var(--bk-safe-top)+0.5rem)] bk-hands md:top-3">
          <CloseButton onGrownClose={onGrownClose} />
          <IconButton
            onPhoto
            size={22}
            icon={meal.is_favorite ? BookmarkCheck : Bookmark}
            label={meal.is_favorite ? "Remove from favorites" : "Save as a favorite"}
            disabled={busy}
            className={meal.is_favorite ? "bg-accent! text-on-accent!" : ""}
            onClick={() =>
              void run(async () => void (await updateMeal(sb, meal.id, { is_favorite: !meal.is_favorite })), "We couldn’t change that. Try again.")
            }
          />
        </div>
      </div>

      <div className="flex flex-col gap-4 px-4 pb-6 pt-3">
        <div>
          <h2 data-page-name className="text-pretty break-words font-display text-display text-ink">{meal.name}</h2>
          <p data-testid="dinner-line" className="mt-0.5 text-small text-ink-soft">
            {dinnerLine({
              day: day === tonight ? "Tonight" : dayName(day),
              minutes: meal.total_minutes,
              note: dayNote(domainMeal, people, override, meal.source_url, state.kind === "double"),
            })}
            {credit && `. Photo: ${credit}`}
          </p>
          {meal.recipe_from && <p className="text-small text-ink-soft">From {meal.recipe_from}</p>}
        </div>

        {error && <ErrorBanner message={error.message} actionLabel="Try again" onAction={error.retry ?? undefined} />}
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

        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2 [&>*]:grow [&>*]:basis-20 [&>*]:px-1! max-[389px]:[&>*]:text-small">
            <button ref={mover} type="button" disabled={busy || !online} onClick={() => setView("move")} className={ghostButton}>
              Move night
            </button>
            <ButtonLink variant="ghost" href={weekHref(`/week/add?day=${day}&slot=${weekMeal.slot}`)} aria-label={`Change ${dayName(day)}’s dinner`}>
              Change
            </ButtonLink>
            {usual && (
              <button ref={opener} type="button" disabled={busy || base <= 0 || !online} onClick={() => setView("pick")} className={ghostButton}>
                Cook double
              </button>
            )}
          </div>
          {!usual && <CookDoubleRow state={state} disabled={busy || base <= 0} offline={false} buttonRef={opener} onOpen={() => setView("pick")} />}
          {!online && <p className="text-small text-ink-soft">{sayWeek(OFFLINE_LINE)}</p>}
        </div>

        <SidesSection
          dinner={meal}
          sides={sides}
          photos={photos}
          people={people}
          dinnerTime={dinnerTime}
          disabled={busy || !online}
          addRef={sider}
          onAdd={() => setView("sides")}
          onRemove={(s) => void run(() => removeSide(sb, s.id), "We couldn’t take that off. Try again.")}
        />

        {scaled.length > 0 && (
          <section aria-label="What you need" className="flex flex-col">
            <h3 className="font-display text-title text-ink">What you need</h3>
            <p className="text-small text-ink-soft">Scaled to {servingsText(target)}</p>
            <ul className="mt-1 grid grid-cols-[minmax(3.75rem,auto)_minmax(0,1fr)] gap-x-3 divide-y divide-line border-b border-line">
              {scaled.map((line, i) => (
                <li key={`${line.canonical}|${i}`} data-writes className="relative col-span-2 grid grid-cols-subgrid items-baseline py-2 text-body text-ink">
                  <span className="bk-price max-w-32 font-bold">
                    <Qty q={roundUpCount(line.qty)} />
                  </span>
                  <span className="min-w-0 break-words">{line.canonical}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-label="About this dinner" className="flex flex-col">
          <h3 className="font-display text-title text-ink">About this dinner</h3>
          <div className="mt-1 divide-y divide-line [&>*]:min-h-13 [&>*]:py-2">
            <MealFacts mealId={meal.id} facts={facts} source={source} onEdit={() => setEditingFacts(true)} />
            <AheadLine sb={sb} meal={meal} dinnerTime={dinnerTime} onChanged={onChanged} />
            {last && lastWords && (
              <div className="bk-split items-center">
                <p data-testid="last-time" className="min-w-0 text-small text-ink">
                  Last time: {lastWords}
                </p>
                <button type="button" className={`${textAction} shrink-0`} onClick={() => setChanging(true)}>
                  Change<span className="sr-only"> how it went</span>
                </button>
              </div>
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
                      await updateMeal(sb, meal.id, { is_regular: on });
                    } catch (e) {
                      setRegular(!on);
                      throw e;
                    }
                  }, "That didn’t save. Try again.");
                }}
              />
            </div>
            {(meal.card_paths?.length ?? 0) > 0 && (
              <button type="button" onClick={() => setCard(true)} className={`${quietLink} w-full justify-between`}>
                See the card
                <Icon icon={ChevronRight} size={18} />
              </button>
            )}
            {meal.source_url && (
              <a href={meal.source_url} target="_blank" rel="noopener noreferrer" className={`${quietLink} w-full justify-between`}>
                Open the full recipe
                <Icon icon={ChevronRight} size={18} />
              </a>
            )}
          </div>
        </section>

        <div className="flex flex-col gap-2">
          <label className={`${softButton} bk-focus-within cursor-pointer`}>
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
      </div>
      {card && <CardSheet paths={meal.card_paths} from={meal.recipe_from} onClose={() => setCard(false)} />}
      {editingFacts && (
        <MealFactsSheet mealName={meal.name} facts={facts} source={source} onSave={saveFacts} onClose={() => setEditingFacts(false)} />
      )}
      {changing && last && (
        <VerdictSheet mealName={meal.name} people={people} initial={last.votes} onSave={changeAnswer} onClose={() => setChanging(false)} />
      )}
    </Sheet>
  );
}

/** The way back over the photo's top corner, on the side of the hand that holds the phone (.bk-hands). It lives inside the Sheet so it can use the sheet's own exit. */
function CloseButton({ onGrownClose }: { onGrownClose?: () => void }) {
  const close = useSheetClose();
  return <IconButton onPhoto size={22} icon={ChevronLeft} label="Close" onClick={onGrownClose ?? close} />;
}

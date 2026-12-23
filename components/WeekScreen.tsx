"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { ChevronRight, History, Mic, X } from "lucide-react";
import { safewayNote } from "@/lib/list/prices";
import { BudgetSentence } from "@/components/BudgetSentence";
import { BasicsCard } from "@/components/basics/BasicsCard";
import { SchoolDaysSheet } from "@/components/basics/SchoolDaysSheet";
import { BusyLine } from "@/components/busy/BusyLine";
import { BusyNightsSheet } from "@/components/busy/BusyNightsSheet";
import { FlagLines } from "@/components/flags/FlagLines";
import { LeftoverSheet } from "@/components/leftovers/LeftoverSheet";
import { MealSheet } from "@/components/MealSheet";
import { MealTile } from "@/components/MealTile";
import { Sheet } from "@/components/Sheet";
import { Button, ButtonLink, IconButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { TalkSheet } from "@/components/suggest/TalkSheet";
import { Toast } from "@/components/ui/Toast";
import { ErrorBanner, Loading, SkeletonTile } from "@/components/ui/states";
import { OpenDay } from "@/components/week/OpenDay";
import { AddedLine } from "@/components/plan/AddedLine";
import { PlanEntry } from "@/components/plan/PlanEntry";
import { TonightHero } from "@/components/week/TonightHero";
import { UseUpLine } from "@/components/use-up/UseUpLine";
import { SalesLine } from "@/components/sales/SalesLine";
import { useWeekData } from "@/components/useWeekData";
import { PrepCard } from "@/components/prep/PrepCard";
import { VerdictCard } from "@/components/verdicts/VerdictCard";
import { useDinnerToAsk, useOffline, type Ask } from "@/components/verdicts/useDinnerToAsk";
import { useWeekList } from "@/lib/useWeekList";
import { addWeekMeals } from "@/lib/db/queries/plan";
import { copyWeek, undoCopy, type CopiedDinner } from "@/lib/db/queries/weeks";
import { toMeal, updateMeal } from "@/lib/db/queries/meals";
import type { Household, MealRow } from "@/lib/db/rows";
import { weekBasics } from "@/lib/domain/basics";
import { busyDays as allBusyDays } from "@/lib/domain/busy";
import { allergyNames, findFlags } from "@/lib/domain/flags";
import { cookNightOf, cookState, isLeftover } from "@/lib/domain/leftovers";
import { householdServings } from "@/lib/domain/portions";
import { dinnerClock } from "@/lib/domain/prep";
import { dinnerDate, daysOfWeek, todayIn, type Day } from "@/lib/domain/weeks";
import { useFlipList } from "@/lib/motion/flip";
import { tick } from "@/lib/motion/haptics";
import { DUR, prefersReducedMotion } from "@/lib/motion/motion";
import { newlyFilled, takeSettle } from "@/lib/motion/settle";
import { morph, supportsViewTransitions } from "@/lib/motion/view-transition";
import { photoVerdict } from "@/lib/photos/verdict";
import { quietLink, shelfAboveNav } from "@/lib/ui";
import { boardOrder } from "@/lib/week/board-order";
import { useMediaQuery, WIDE_QUERY } from "@/lib/useMediaQuery";
import { extraCost } from "@/lib/plan/cost";
import { lunchboxCount, schoolDaysOf, sourceName } from "@/lib/week/basics-copy";
import { dayShort, formatWeekRange } from "@/lib/week/format";
import { leftoverRowNote } from "@/lib/week/leftover-copy";
import { dayNote } from "@/lib/week/note";
import { slowNote } from "@/lib/recipes/search/quick";
import { undoneLine } from "@/lib/domain/plan-words";
import { readAdded, type AddedNote } from "@/lib/plan/added";
import { openNights } from "@/lib/plan/inputs";

// The open reveal plays once per page session: not on realtime reloads, not on coming back from a sheet or Add a meal.
let revealedThisSession = false;
const HERO = "hero";

/** The photo box of a day's tile (or of tonight's hero), the thing that grows into the sheet. */
const photoBoxOf = (d: Day): HTMLElement | null =>
  document.querySelector<HTMLElement>(`[data-testid="day-row-${d}"] [data-photo-state]`);

/** No element keeps a view-transition-name once a morph is over, whatever happened in the middle of it. */
const clearPhotoNames = () =>
  document.querySelectorAll<HTMLElement>('[style*="meal-photo"]').forEach((el) => {
    el.style.viewTransitionName = "";
  });

const weekdayOf = (ymd: string): string =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));

export function WeekScreen({ household }: { household: Household }) {
  const { sb, data, error, live, changes, reload } = useWeekData(household);
  // The dinner card loads on its own and fails quietly: it is never part of the week's load.
  const { ask, reload: reloadAsk } = useDinnerToAsk(household, sb, changes);
  // The card the family just answered stays up while "Saved." shows, though the dinner no longer needs asking.
  const [held, setHeld] = useState<Ask | null>(null);
  const offline = useOffline();
  const card = held ?? ask;
  const list = useWeekList(household, data?.week.id ?? null);
  const [openDay, setOpenDay] = useState<Day | null>(null);
  // The sheet opened by its photo growing, so it does not also slide in, and Close shrinks the photo back.
  const [grown, setGrown] = useState(false);
  const pending = useRef(false); // a tap is waiting for its transition to swap the page
  const opening = useRef(false); // the open transition is still playing
  const flight = useRef(0); // which transition is the latest
  // Keys (the hero, or a day) that play the open reveal, with their place in the stagger; emptied as each finishes.
  const [reveal, setReveal] = useState<ReadonlyMap<string, number>>(new Map());
  // Days whose tile is settling into place right now.
  const [settling, setSettling] = useState<ReadonlySet<string>>(new Set());
  const filledBefore = useRef<string[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [talking, setTalking] = useState(false);
  const [copying, setCopying] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [copied, setCopied] = useState<CopiedDinner[] | null>(null);
  // A line shown on the week after a sheet closes on its own (e.g. the dinner was taken off on the other phone).
  const [notice, setNotice] = useState<string | null>(null);
  const [busyOpen, setBusyOpen] = useState(false);
  const [schoolOpen, setSchoolOpen] = useState(false);
  // What "Use this week" just did, for a minute: read on arrival (it is on the phone, not on the server).
  const [added, setAdded] = useState<AddedNote | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAdded(readAdded());
  }, []);

  // Meals whose photo turned out too small for a hero this session, and the widths already written back.
  const [demoted, setDemoted] = useState<ReadonlySet<string>>(new Set());
  const boardRef = useRef<HTMLDivElement>(null);
  const wide = useMediaQuery(WIDE_QUERY);
  const [store] = useState(() => ({
    wrote: new Set<string>(),
    meals: new Map<string, MealRow>(),
    refs: new Map<string, (img: HTMLImageElement | null) => void>(),
    loaded: new Map<string, { img: HTMLImageElement; onLoad: () => void }>(),
  }));
  const meals = data?.meals;
  useEffect(() => {
    store.meals.clear();
    meals?.forEach((m, id) => store.meals.set(id, m));
  }, [meals, store]);

  /** A ref for a meal's photo that writes the photo's width back once, so the next load knows it and nothing jumps. */
  const widthRef = useCallback(
    (mealId: string) => {
      let ref = store.refs.get(mealId);
      if (!ref) {
        ref = (img) => {
          const old = store.loaded.get(mealId);
          if (old) {
            old.img.removeEventListener("load", old.onLoad);
            store.loaded.delete(mealId);
          }
          if (!img) return;
          const report = () => {
            const w = img.naturalWidth;
            const meal = store.meals.get(mealId);
            // One write per meal and picture: a changed photo is a new key, so its width is written again.
            const key = `${mealId}|${meal?.photo_path ?? meal?.photo_url ?? ""}`;
            if (w <= 0 || store.wrote.has(key)) return;
            const known = meal?.photo_width;
            if (known !== null && known !== undefined) return;
            store.wrote.add(key);
            updateMeal(sb, mealId, { photo_width: w }).catch(() => store.wrote.delete(key));
          };
          img.addEventListener("load", report);
          store.loaded.set(mealId, { img, onLoad: report });
          if (img.complete) report();
        };
        store.refs.set(mealId, ref);
      }
      return ref;
    },
    [sb, store],
  );

  const slot = household.slots[0] ?? "dinner";
  const days = daysOfWeek(household.week_start as Day);
  const servings = data ? householdServings(data.people) : null;
  const forDay = (d: Day) => data?.weekMeals.find((m) => m.day === d && m.slot === slot) ?? null;
  const open = openDay && data ? forDay(openDay) : null;
  const openMeal = open && data ? (data.meals.get(open.meal_id) ?? null) : null;
  // A sheet whose row is gone (taken off here or on the other phone) is closed for good, so a dinner that later
  // lands on that night does not open a sheet by itself.
  // Set during render (React re-renders at once, before painting), as React's docs advise over an effect.
  if (openDay !== null && data && open === null) {
    setOpenDay(null);
    setGrown(false);
  }
  const mealNames = Object.fromEntries([...(data?.meals ?? [])].map(([id, m]) => [id, m.name]));
  // The usual breakfasts and lunchboxes for this week, and what a different set of days off would make of them.
  const basicsFor = useCallback(
    (daysOff: Day[]) =>
      data
        ? weekBasics(data.basics, data.people, days, { daysOff, breakfastPlanned: [], weekStart: data.week.week_start }, (b, p) => sourceName(b, p, data.people)).planned
        : [],
    [data, days],
  );
  const basicsPlanned = useMemo(() => basicsFor(data?.daysOff ?? []), [basicsFor, data?.daysOff]);
  const usualBoxes = useMemo(() => lunchboxCount(basicsFor([])), [basicsFor]);
  const addsCents = useMemo(() => (list.raw ? extraCost(list.raw) : null), [list.raw]);
  const busyDays = data ? allBusyDays(data.busy.every, data.busy.thisWeek) : [];

  const today = todayIn(household.time_zone);
  const tonight = data ? (days.find((d) => dinnerDate(data.week.week_start, d) === today) ?? null) : null;

  /** What a day shows: its name, the allergy lines to keep in view, the note and the photo. A leftovers night is named "Leftovers". */
  const dayInfo = (d: Day) => {
    const wm = forDay(d);
    const meal = wm && data ? data.meals.get(wm.meal_id) : null;
    if (!wm || !meal || !data) return null;
    const domain = toMeal(meal);
    const flags = data.people.length > 0 ? findFlags(allergyNames(domain), data.people).filter((f) => f.kind === "allergy") : [];
    const lines = flags.length > 0 ? <FlagLines flags={flags} people={data.people} onPhoto={false} /> : null;
    const photo = data.photos[meal.id] ?? null;
    if (isLeftover(wm)) {
      const cook = cookNightOf(data.weekMeals, wm);
      // With its cooking night missing from the week, the note is the meal's name alone.
      const note = cook ? leftoverRowNote(meal.name, cook.day as Day) : meal.name;
      return { meal, name: "Leftovers", favorite: false, leftover: true, photo, note, tileNote: note, lines, flags };
    }
    const servingsOverride = wm.servings_override === null ? null : Number(wm.servings_override);
    const double = cookState(wm, data.weekMeals, servings ?? 0).kind === "double";
    // A slow dinner on a busy night says how long it takes. No warning (no nagging): just the time.
    const slow = slowNote(meal, busyDays.includes(d));
    const note = [dayNote(domain, data.people, servingsOverride, meal.source_url, double), slow].filter(Boolean).join(" · ");
    return {
      meal,
      name: meal.name,
      favorite: meal.is_favorite,
      leftover: false,
      photo,
      note,
      // A tile keeps what is different about the night (leftovers, a person's change), not the "everyone" default.
      tileNote: note
        .split(" · ")
        .filter((part) => part !== "Everyone vegetarian" && part !== "Everyone eats this")
        .join(" · "),
      lines,
      flags,
    };
  };
  const tonightInfo = tonight ? dayInfo(tonight) : null;
  const openDays = data ? openNights({ days, weekStart: data.week.week_start, today, weekMeals: data.weekMeals, slot }) : [];
  const openCount = openDays.length;
  // A hero needs a photo whose width is known and big enough: with an unknown width the dinner starts as a tile.
  const heroOk =
    !!tonightInfo &&
    !!tonightInfo.photo &&
    tonightInfo.meal.photo_width !== null &&
    tonightInfo.meal.photo_width > 0 &&
    photoVerdict("hero", tonightInfo.meal.photo_width) === "ok" &&
    !demoted.has(tonightInfo.meal.id);
  // A laptop or iPad landscape shows the whole week in one row (no hero); a phone puts tonight first.
  const board = boardOrder(days, tonight, heroOk ? tonight : null, wide);
  const heroDay = board.hero;
  const cells = data ? board.cells : [];
  const flipKey = data ? `${heroDay ?? "-"}|${cells.map((d) => `${d}${forDay(d)?.meal_id ?? ""}`).join(",")}` : "";
  // Moved tiles are picked up and set down (a 4% lift), so a swap reads as two meals trading places.
  useFlipList(boardRef, flipKey, { lift: 0.04 });

  // The order the open reveal plays in: the hero first, then the pinboard in week order.
  const orderKey = data ? [...(heroDay ? [HERO] : []), ...cells].join(",") : "";
  const hasData = !!data;
  const filledKey = data ? data.weekMeals.filter((m) => m.slot === slot).map((m) => m.day).join(",") : "";

  // Each time week data arrives: the first time in this page session the pinboard reveals, and a dinner that just
  // landed on a day (added here, or by the other phone) settles into it. Layout effect: the classes are on before the first paint.
  useLayoutEffect(() => {
    if (!hasData) return;
    const filled = filledKey === "" ? [] : filledKey.split(",");
    const marked = takeSettle();
    const order = orderKey.split(",").filter((k) => k !== "");
    // Only a day with its own tile settles (a hero has none, and its photo never moves).
    const arrived = [...new Set([...(marked ? [marked] : []), ...newlyFilled(filledBefore.current, filled)])].filter(
      (d) => filled.includes(d) && order.includes(d),
    );
    filledBefore.current = filled;
    if (!revealedThisSession) {
      revealedThisSession = true;
      // A tile that settles does not also reveal: one entrance per element.
      setReveal(new Map(order.flatMap((k, i) => (arrived.includes(k) ? [] : [[k, i] as [string, number]]))));
      setTimeout(() => setReveal(new Map()), 1200); // a safety net if an animation never reports its end
    }
    if (arrived.length > 0) {
      // A day that settles has no reveal due as well, even if one is still waiting (a dinner added from the other phone).
      setReveal((prev) => {
        if (!arrived.some((d) => prev.has(d))) return prev;
        const next = new Map(prev);
        for (const d of arrived) next.delete(d);
        return next;
      });
      setSettling((prev) => new Set([...prev, ...arrived]));
      if (marked && arrived.includes(marked)) setTimeout(() => tick(), 150);
      setTimeout(() => setSettling((prev) => new Set([...prev].filter((d) => !arrived.includes(d)))), DUR.settle);
    }
  }, [hasData, filledKey, orderKey]);

  const endReveal = (key: string) => (e: React.AnimationEvent) => {
    if (e.target !== e.currentTarget) return;
    setReveal((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
  };
  /** The reveal's class and stagger step for a key, while it is still due. */
  const revealProps = (key: string): { className: string; style?: React.CSSProperties; onAnimationEnd?: (e: React.AnimationEvent) => void } => {
    const step = reveal.get(key);
    return step === undefined
      ? { className: "" }
      : { className: "bk-reveal", style: { "--i": step } as React.CSSProperties, onAnimationEnd: endReveal(key) };
  };

  /** Opens a dinner: its photo grows into the sheet where the browser can do that, otherwise the sheet slides up. */
  async function openDinner(d: Day) {
    // A second tap before the sheet is there (a double tap) does nothing; a tap while a transition plays is still a tap.
    if (open || pending.current) return;
    setNotice(null);
    // A leftovers night opens its own sheet, which has no photo to grow into: it just slides up.
    const leftoverNight = forDay(d);
    const from = leftoverNight && isLeftover(leftoverNight) ? null : photoBoxOf(d);
    if (!from || prefersReducedMotion() || !supportsViewTransitions()) {
      setGrown(false);
      setOpenDay(d);
      return;
    }
    const id = ++flight.current;
    pending.current = true;
    opening.current = true;
    try {
      await morph({
        from,
        to: () => document.querySelector<HTMLElement>("[data-sheet-photo]"),
        update: () => {
          flushSync(() => {
            setGrown(true);
            setOpenDay(d);
          });
          pending.current = false;
        },
      });
    } finally {
      pending.current = false;
      if (flight.current === id) {
        opening.current = false;
        clearPhotoNames();
      }
    }
  }

  /** Close on a sheet the photo grew into: the photo shrinks back to its tile. A tap while the photo is still growing just closes. */
  async function closeDinner() {
    const d = openDay;
    if (!d || pending.current) return;
    if (opening.current) {
      setOpenDay(null);
      setGrown(false);
      clearPhotoNames();
      return;
    }
    const id = ++flight.current;
    pending.current = true;
    try {
      await morph({
        from: document.querySelector<HTMLElement>("[data-sheet-photo]"),
        to: () => photoBoxOf(d),
        update: () => {
          flushSync(() => {
            setOpenDay(null);
            setGrown(false);
          });
          pending.current = false;
        },
      });
    } finally {
      pending.current = false;
      if (flight.current === id) {
        clearPhotoNames();
        document.querySelector<HTMLElement>(`[data-testid="day-row-${d}"] button`)?.focus({ preventScroll: true });
      }
    }
  }

  const demote = (id: string) => setDemoted((prev) => new Set(prev).add(id));

  const tile = (d: Day) => {
    const info = dayInfo(d);
    const busy = busyDays.includes(d);
    if (!info || !data) return <OpenDay day={d} slot={slot} tonight={d === tonight} wide={d === tonight} busy={busy} />;
    const { meal } = info;
    const isTonight = d === tonight;
    return (
      <MealTile
        name={info.name}
        photo={info.photo}
        preview={meal.photo_preview}
        width={meal.photo_width}
        stamp={isTonight ? "Tonight" : dayShort(d)}
        stampTone={isTonight ? "tonight" : "day"}
        note={info.tileNote}
        lines={info.lines}
        favorite={info.favorite}
        busy={busy}
        noteLines={info.leftover ? 3 : 2}
        onOpen={() => void openDinner(d).catch(() => {})}
        imgRef={widthRef(meal.id)}
      />
    );
  };

  async function repeat() {
    if (!data?.lastWeek) return;
    setCopying(true);
    setCopyError(false);
    try {
      // Only the nights still ahead: a dinner already eaten is history, and its food would land on the list again.
      const ahead = days.filter((d) => dinnerDate(data.week.week_start, d) >= todayIn(household.time_zone));
      const added = await copyWeek(sb, data.lastWeek.id, data.week.id, ahead);
      setConfirming(false);
      if (added.length > 0) setCopied(added);
      else setNotice("Nothing to copy: last week has no dinners for the nights still open.");
      await reload();
    } catch {
      setCopyError(true);
    } finally {
      setCopying(false);
    }
  }

  async function undoRepeat() {
    if (!copied) return;
    setCopied(null);
    try {
      await undoCopy(sb, copied);
    } catch {
      setNotice("We couldn’t undo that. Take the dinners off one at a time.");
    }
    await reload();
  }

  const budget = (
    <>
      <BudgetSentence
        totalCents={list.totals.totalCents}
        targetCents={household.budget_cents}
        cushionCents={household.cushion_cents}
        exact={!!household.kroger_location_id && list.safewayCounted === 0}
        missing={list.totals.missingEstimates}
        extraNote={safewayNote(list.safewayCounted)}
        totalTestId="week-total"
      />
      <ButtonLink variant="main" href="/list">
        Build shopping list
      </ButtonLink>
    </>
  );
  const nightLines = (
    <>
      {data && <BusyLine days={busyDays} weekDays={days} onOpen={() => setBusyOpen(true)} />}
      <UseUpLine foods={list.raw ? (list.raw.useUp ?? []) : null} />
      <SalesLine household={household} people={data?.people ?? null} />
    </>
  );

  return (
    <section data-live={live ? "on" : undefined} className="flex flex-1 flex-col">
      <ScreenHeader
        title="This week"
        action={
          <div className="flex items-center gap-1">
            <IconButton icon={Mic} label="Talk to Basket" disabled={!data} onClick={() => setTalking(true)} />
            <Button variant="ghost" className="disabled:opacity-60" aria-label="Repeat last week" disabled={!data?.lastWeek || data.lastWeek.count === 0} onClick={() => setConfirming(true)}>
              <Icon icon={History} size={18} />
              Repeat
            </Button>
          </div>
        }
      />
      {talking && data && (
        <TalkSheet
          people={data.people}
          // A favorite goes on the first open night from tonight on; none open, no Put on.
          night={openDays[0] ?? null}
          slot={slot}
          onPutFavorite={async (mealId, night) => {
            // Never over a dinner the other phone just put there: the sheet says it didn't work, and the reload moves
            // the button on to the next open night.
            const r = await addWeekMeals(sb, { householdId: household.id, weekId: data.week.id, slot, rows: [{ day: night, mealId }] });
            if (r.skipped.length > 0) {
              void reload();
              throw new Error("night taken");
            }
            setTalking(false);
            await reload();
          }}
          onClose={() => setTalking(false)}
        />
      )}

      <div>
        {data && heroDay && tonightInfo && (
          <TonightHero
            day={heroDay}
            name={tonightInfo.name}
            photo={tonightInfo.photo}
            preview={tonightInfo.meal.photo_preview}
            width={tonightInfo.meal.photo_width}
            credit={tonightInfo.meal.photo_credit}
            note={tonightInfo.note}
            lines={tonightInfo.flags.length > 0 ? <FlagLines flags={tonightInfo.flags} people={data.people} onPhoto /> : null}
            favorite={tonightInfo.favorite}
            busy={busyDays.includes(heroDay)}
            onOpen={() => void openDinner(heroDay).catch(() => {})}
            reveal={revealProps(HERO)}
            onDemote={() => demote(tonightInfo.meal.id)}
            imgRef={widthRef(tonightInfo.meal.id)}
          />
        )}
        {!data && !error && <SkeletonTile crop="hero" />}

        <div className="bk-gutter flex items-center justify-between gap-2 text-small">
          <p className="min-h-5 min-w-0">
            <span data-testid="week-range">{data ? formatWeekRange(data.week.week_start) : ""}</span>
            {servings !== null && <span className="text-ink-soft"> · feeds about {servings}</span>}
          </p>
          <Link href="/household" className={`${quietLink} -mr-1 shrink-0`}>
            Who’s eating
            <Icon icon={ChevronRight} size={18} />
          </Link>
        </div>

        {/* The live region stays mounted, so a notice put into it is read out. */}
        <div role="status" data-testid="week-status">
          {added && (
            <AddedLine
              sb={sb}
              note={added}
              onUndone={(kept) => {
                setAdded(null);
                setNotice(undoneLine(kept));
              }}
              onChanged={reload}
            />
          )}
          {notice && (
            <div className="bk-gutter mt-2">
              <div data-testid="week-notice" className="flex items-center gap-2 rounded-md bg-sunk py-1 pl-3 pr-1 text-small text-ink">
                <p className="min-w-0 flex-1">{notice}</p>
                <IconButton icon={X} size={18} label="Dismiss" onClick={() => setNotice(null)} />
              </div>
            </div>
          )}
        </div>

        {!wide && <PrepCard household={household} sb={sb} changes={changes} />}
        {data && card && data.people.length > 0 && (
          <VerdictCard
            key={`${card.dinner.mealId}|${card.dinner.date}`}
            ask={card}
            dayName={weekdayOf(card.dinner.date)}
            people={data.people}
            offline={offline}
            sb={sb}
            householdId={household.id}
            onHold={setHeld}
            onDone={reloadAsk}
          />
        )}

        <section aria-label="Dinners" className="bk-gutter mt-2">
          {data && openCount > 0 && <PlanEntry open={openCount} />}
          {error && !data ? (
            <ErrorBanner message="Couldn’t load this week." actionLabel="Try again" onAction={() => void reload()} />
          ) : !data ? (
            <div className="grid grid-cols-2 items-start gap-2">
              {[0, 1, 2, 3].map((i) => (
                <SkeletonTile key={i} crop="tile" />
              ))}
              <Loading label="Loading this week" />
            </div>
          ) : (
            // A two-column grid in week order, row by row (tonight first when it is a tile or an open row). Cells
            // stretch to the tallest in their row, so a short tile or an Add row never leaves a hole beside a tall one.
            <div ref={boardRef} className="grid grid-cols-2 items-stretch gap-2 wide:grid-cols-7 wide:gap-3">
              {cells.map((d) => {
                const { className, ...rest } = revealProps(d);
                return (
                  <div
                    key={d}
                    data-testid={`day-row-${d}`}
                    data-flip-key={d}
                    {...rest}
                    data-tonight={wide && d === tonight ? "on" : undefined}
                    className={`flex rounded-md ${d === board.fullWidth && !forDay(d) ? "col-span-2" : ""} ${wide && d === tonight ? "-translate-y-2.5 shadow-accent" : ""} ${className} ${settling.has(d) ? "bk-settle" : ""}`}
                  >
                    {tile(d)}
                  </div>
                );
              })}
            </div>
          )}
          {!wide && nightLines}
        </section>
        {wide && data && (
          // Under the week on a big screen: prep ahead, this week's nights, and the budget, side by side.
          <div data-testid="week-wide-cards" className="bk-gutter mt-4 grid grid-cols-3 items-start gap-4">
            <PrepCard household={household} sb={sb} changes={changes} />
            <div className="flex flex-col gap-2 rounded-lg bg-surface p-4 shadow-card">{nightLines}</div>
            <div className="flex flex-col gap-3 rounded-lg bg-surface p-4 shadow-card">{budget}</div>
          </div>
        )}
        {data && (
          <BasicsCard
            planned={basicsPlanned}
            people={data.people}
            weekDays={days}
            daysOff={data.daysOff}
            addsCents={addsCents}
            onSchoolDays={() => setSchoolOpen(true)}
          />
        )}
      </div>

      <div className="mt-auto" />
      {!wide && (
        <div className={shelfAboveNav}>
          <div data-testid="week-budget-card" className="flex flex-col gap-2 rounded-lg bg-surface p-3 shadow-card">
            {budget}
          </div>
        </div>
      )}
      {data && openDay && open && openMeal && isLeftover(open) && (
        <LeftoverSheet
          sb={sb}
          leftover={open}
          cook={cookNightOf(data.weekMeals, open)}
          meal={openMeal}
          photo={data.photos[openMeal.id] ?? null}
          people={data.people}
          nights={data.weekMeals}
          mealNames={mealNames}
          weekDays={days}
          busyDays={busyDays}
          onClose={() => {
            setOpenDay(null);
            setGrown(false);
          }}
          onNotice={setNotice}
          onChanged={reload}
        />
      )}

      {data && openDay && open && openMeal && !isLeftover(open) && (
        <MealSheet
          sb={sb}
          householdId={household.id}
          meal={openMeal}
          weekMeal={open}
          day={openDay}
          photo={data.photos[openMeal.id] ?? null}
          people={data.people}
          nights={data.weekMeals}
          mealNames={mealNames}
          weekDays={days}
          busyDays={busyDays}
          dinnerTime={dinnerClock(household.dinner_time)}
          enter={grown ? "none" : "slide"}
          onGrownClose={grown ? () => void closeDinner() : undefined}
          onClose={() => {
            setOpenDay(null);
            setGrown(false);
          }}
          onNotice={setNotice}
          onChanged={reload}
        />
      )}

      {data && busyOpen && (
        <BusyNightsSheet
          sb={sb}
          householdId={household.id}
          weekId={data.week.id}
          weekDays={days}
          busy={data.busy}
          onClose={() => setBusyOpen(false)}
          onChanged={reload}
        />
      )}

      {data && schoolOpen && (
        <SchoolDaysSheet
          sb={sb}
          weekId={data.week.id}
          weekStart={data.week.week_start}
          weekDays={days}
          schoolDays={schoolDaysOf(basicsPlanned)}
          daysOff={data.daysOff}
          countFor={(off) => lunchboxCount(basicsFor(off))}
          usual={usualBoxes}
          offline={offline}
          onClose={() => setSchoolOpen(false)}
          onChanged={reload}
        />
      )}

      {copied && (
        <Toast
          message={`Added ${copied.length} ${copied.length === 1 ? "dinner" : "dinners"} from last week`}
          tone="ok"
          action={{ label: "Undo", onAction: () => void undoRepeat() }}
          ms={8000}
          onDone={() => setCopied(null)}
          testId="repeat-undo"
          focusAction
        />
      )}

      {confirming && (
        <Sheet label="Repeat last week" title="Repeat last week" onClose={() => setConfirming(false)}>
          <div className="flex flex-col gap-3 px-4 pb-4">
            <p className="text-body font-semibold">Copy last week’s dinners into this week’s open nights? What’s already planned stays.</p>
            {copyError && (
              <p role="alert" className="text-small font-semibold text-error">
                We couldn’t copy last week. Try again.
              </p>
            )}
            <Button variant="main" busy={copying} busyLabel="Copying…" onClick={() => void repeat()}>
              Copy dinners
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </Sheet>
      )}
    </section>
  );
}

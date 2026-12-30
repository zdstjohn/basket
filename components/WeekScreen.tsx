"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CalendarPlus, ChevronRight, History, Mic, X } from "lucide-react";
import { safewayNote } from "@/lib/list/prices";
import { BudgetSentence } from "@/components/BudgetSentence";
import { BasicsCard } from "@/components/basics/BasicsCard";
import { SchoolDaysSheet } from "@/components/basics/SchoolDaysSheet";
import { BusyLine } from "@/components/busy/BusyLine";
import { BusyNightsSheet } from "@/components/busy/BusyNightsSheet";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { FlagLines } from "@/components/flags/FlagLines";
import { LeftoverSheet } from "@/components/leftovers/LeftoverSheet";
import { MealSheet } from "@/components/MealSheet";
import { Sheet } from "@/components/Sheet";
import { Button, ButtonLink, IconButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { TalkSheet } from "@/components/suggest/TalkSheet";
import { Toast } from "@/components/ui/Toast";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { DayRow } from "@/components/week/DayRow";
import { DayStrip } from "@/components/week/DayStrip";
import { TonightPhoto } from "@/components/week/TonightPhoto";
import { AddedLine } from "@/components/plan/AddedLine";
import { UseUpLine } from "@/components/use-up/UseUpLine";
import { SalesLine } from "@/components/sales/SalesLine";
import { useWeekData, type WeekData } from "@/components/useWeekData";
import { useShownWeek, useWeekHref } from "@/components/useWeekPick";
import { useHeldWeeks, useNextWeek, useSayWeek } from "@/components/week/WeekScope";
import { useTurnByHand } from "@/components/week/useTurnByHand";
import { WeekSwitch } from "@/components/week/WeekSwitch";
import { PrepCard } from "@/components/prep/PrepCard";
import { VerdictCard } from "@/components/verdicts/VerdictCard";
import { useDinnerToAsk, useOffline, type Ask } from "@/components/verdicts/useDinnerToAsk";
import { useWeekList } from "@/lib/useWeekList";
import { addWeekMeals } from "@/lib/db/queries/plan";
import { copyWeek, undoCopy, type CopiedDinner } from "@/lib/db/queries/weeks";
import { setMealPhoto, toMeal, updateMeal } from "@/lib/db/queries/meals";
import type { Household, MealRow } from "@/lib/db/rows";
import { weekBasics } from "@/lib/domain/basics";
import { busyDays as allBusyDays } from "@/lib/domain/busy";
import { allergyNames, findFlags, personLabel } from "@/lib/domain/flags";
import { cookNightOf, cookState, isLeftover } from "@/lib/domain/leftovers";
import { sidesFor, withSides } from "@/lib/domain/sides";
import { householdServings } from "@/lib/domain/portions";
import { dinnerClock } from "@/lib/domain/prep";
import { dinnerDate, daysOfWeek, todayIn, type Day } from "@/lib/domain/weeks";
import { useFlipList } from "@/lib/motion/flip";
import { tick } from "@/lib/motion/haptics";
import { DUR, prefersReducedMotion } from "@/lib/motion/motion";
import { newlyFilled, takeSettle } from "@/lib/motion/settle";
import { morph, supportsViewTransitions } from "@/lib/motion/view-transition";
import { arrivePage, nameAt } from "@/lib/motion/dinner-page";
import { putDown } from "@/lib/motion/leaf";
import { sendToList } from "@/lib/motion/list-write";
import { arrive, totalLeft } from "@/lib/motion/week-turn";
import { resizeForUpload, uploadMealPhoto } from "@/lib/photos/upload";
import { leftPage, plate, underPlate } from "@/lib/photos/plate";
import { photoVerdict } from "@/lib/photos/verdict";
import { ghostButton, quietLink } from "@/lib/ui";
import { tonightParts } from "@/lib/week/cover";
import { useMediaQuery, WIDE_QUERY } from "@/lib/useMediaQuery";
import { extraCost } from "@/lib/plan/cost";
import { lunchboxCount, schoolDaysOf, sourceName } from "@/lib/week/basics-copy";
import { dayName, formatMinutes } from "@/lib/week/format";
import { leftoverRowNote } from "@/lib/week/leftover-copy";
import { dayNote, hasMeatOrFish } from "@/lib/week/note";
import { slowNote } from "@/lib/recipes/search/quick";
import { pickOf } from "@/lib/plan/kids-words";
import { undoneLine } from "@/lib/domain/plan-words";
import { readAdded, type AddedNote } from "@/lib/plan/added";
import { openNights } from "@/lib/plan/inputs";
import { nextWeekStart, thisWeekStart, withWeek } from "@/lib/week/pick";

// The open reveal plays once per page session: not on realtime reloads, not on coming back from a sheet or Add a meal.
let revealedThisSession = false;

/** Each week's total as last seen: it stands until the new one is worked out, and a dinner just added rolls it up from there. */
const lastTotals = new Map<string, { totalCents: number; missingEstimates: number }>();

/** The photo box in what was tapped (a row, a day in the strip) or in a day's row: the thing that grows into the dinner's page. */
const photoBoxOf = (d: Day, from?: HTMLElement | null): HTMLElement | null =>
  (from?.isConnected ? from : document.querySelector(`[data-testid="day-row-${d}"]`))?.querySelector<HTMLElement>("[data-photo-state]") ?? null;

/** No element keeps a view-transition-name once a morph is over, whatever happened in the middle of it. */
const clearPhotoNames = () =>
  document.querySelectorAll<HTMLElement>('[style*="meal-photo"]').forEach((el) => {
    el.style.viewTransitionName = "";
  });

const weekdayOf = (ymd: string): string =>
  new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${ymd}T00:00:00Z`));

export function WeekScreen({ household }: { household: Household }) {
  const { weekStart: shownStart } = useShownWeek(household);
  const nextWeek = useNextWeek();
  const sayWeek = useSayWeek();
  const weekHref = useWeekHref();
  const { sb, data, error, live, changes, ahead, reload } = useWeekData(household);
  const heldWeeks = useHeldWeeks();
  // The dinner card loads on its own and fails quietly: it is never part of the week's load.
  const { ask, reload: reloadAsk } = useDinnerToAsk(household, sb, changes);
  // The card the family just answered stays up while "Saved." shows, though the dinner no longer needs asking.
  const [held, setHeld] = useState<Ask | null>(null);
  const offline = useOffline();
  const card = held ?? ask;
  const list = useWeekList(household, data?.week.id ?? null);
  // A week seen a moment ago keeps its total while its list is worked out again, rather than starting over from $0.
  const totalKey = `${household.id}:${shownStart}`;
  const keptTotal = lastTotals.get(totalKey);
  const totals = list.loading && keptTotal ? keptTotal : list.totals;
  const [rollFrom] = useState(() => (keptTotal ? totalLeft() : null));
  const { totalCents, missingEstimates } = list.totals;
  useEffect(() => {
    if (!list.loading) lastTotals.set(totalKey, { totalCents, missingEstimates });
  }, [totalKey, list.loading, totalCents, missingEstimates]);
  const [openDay, setOpenDay] = useState<Day | null>(null);
  // The sheet opened by its photo growing, so it does not also slide in, and Close shrinks the photo back.
  const [grown, setGrown] = useState(false);
  const pending = useRef(false); // a tap is waiting for its transition to swap the page
  const opening = useRef(false); // the open transition is still playing
  const flight = useRef(0); // which transition is the latest
  const openedFrom = useRef<HTMLElement | null>(null); // what was tapped, so Close shrinks back into it and focus returns there
  // Days that play the open reveal, with their place in the stagger; emptied as each finishes.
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
    const note = readAdded();
    // The other week's note waits there for its minute: it is never said, or undone, on this one.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (note && note.weekStart === shownStart) setAdded(note);
  }, [shownStart]);

  // Meals whose photo turned out too small for a hero this session, and the widths already written back.
  const [demoted, setDemoted] = useState<ReadonlySet<string>>(new Set());
  const boardRef = useRef<HTMLDivElement>(null);
  const wide = useMediaQuery(WIDE_QUERY);
  const [savingPhoto, setSavingPhoto] = useState(false);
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

  /** What goes beside a night's dinner, with its meals (one that did not load is left out). */
  const besideOf = (wm: { id: string; meal_id: string }) =>
    data ? sidesFor(data.sides, wm).flatMap((side) => (data.meals.has(side.mealId) ? [{ side, meal: data.meals.get(side.mealId) as MealRow }] : [])) : [];

  /** What a day shows: its name, the allergy lines to keep in view, the note and the photo. A leftovers night is named "Leftovers". */
  const dayInfo = (d: Day) => {
    const wm = forDay(d);
    const meal = wm && data ? data.meals.get(wm.meal_id) : null;
    if (!wm || !meal || !data) return null;
    const domain = toMeal(meal);
    const beside = isLeftover(wm) ? [] : besideOf(wm).map((s) => toMeal(s.meal));
    // A side's allergy counts as the dinner's own: it is on the same table.
    const flags = data.people.length > 0 ? findFlags([domain, ...beside].flatMap((m) => allergyNames(m)), data.people).filter((f) => f.kind === "allergy") : [];
    const lines = flags.length > 0 ? <FlagLines flags={flags} people={data.people} onPhoto={false} /> : null;
    const photo = data.photos[meal.id] ?? null;
    const picker = wm.picked_by ? data.people.find((p) => p.id === wm.picked_by) : undefined;
    const pick = picker ? pickOf(personLabel(picker, data.people)) : null;
    if (isLeftover(wm)) {
      const cook = cookNightOf(data.weekMeals, wm);
      // With its cooking night missing from the week, the note is the meal's name alone.
      const note = cook ? leftoverRowNote(meal.name, cook.day as Day) : meal.name;
      return { meal, name: "Leftovers", favorite: false, leftover: true, photo, pick: null, who: note, minutes: null, tileNote: note, lines, flags };
    }
    const servingsOverride = wm.servings_override === null ? null : Number(wm.servings_override);
    const double = cookState(wm, data.weekMeals, servings ?? 0).kind === "double";
    // A slow dinner on a busy night says how long it takes. No warning (no nagging): just the time.
    const slow = slowNote(meal, busyDays.includes(d));
    const who = [
      ...dayNote(domain, data.people, servingsOverride, meal.source_url, double)
        .split(" · ")
        // Said of the whole table, so not when a side has meat or fish.
        .filter((part) => part !== "" && !(part === "Everyone vegetarian" && beside.some(hasMeatOrFish))),
      ...(beside.length > 0 ? [withSides(beside.map((m) => m.name))] : []),
    ].join(" · ");
    const note = [who, slow].filter(Boolean).join(" · ");
    return {
      meal,
      name: meal.name,
      favorite: meal.is_favorite,
      leftover: false,
      photo,
      pick,
      who,
      minutes: meal.total_minutes,
      // A row keeps what is different about the night (leftovers, a person's change), not the "everyone" default.
      tileNote: note
        .split(" · ")
        .filter((part) => part !== "Everyone vegetarian" && part !== "Everyone eats this")
        .join(" · "),
      lines,
      flags,
    };
  };
  // The dinner that leads the page: tonight's, or on next week the first one planned.
  const lead = tonight ?? (nextWeek && data ? (days.find((d) => forDay(d) !== null) ?? null) : null);
  const leadInfo = lead ? dayInfo(lead) : null;
  const leadWhen = tonight || !lead ? "Tonight" : `First up on ${dayName(lead)}`;
  const leadParts = leadInfo
    ? tonightParts({ minutes: leadInfo.minutes, note: tonight ? leadInfo.who : leadInfo.tileNote, busy: tonight !== null && busyDays.includes(tonight) })
    : [];
  // Next week with nothing on it yet: the page is about planning it.
  const allOpen = nextWeek && !!data && lead === null;
  const openDays = data ? openNights({ days, weekStart: data.week.week_start, today, weekMeals: data.weekMeals, slot }) : [];
  const openCount = openDays.length;
  // Tonight fills the page only with a photo big enough for it; an unknown width is trusted until the photo loads.
  const cover =
    !leadInfo?.photo || demoted.has(leadInfo.meal.id) || photoVerdict("hero", leadInfo.meal.photo_width) !== "ok";
  const cells = data ? days : [];
  const flipKey = data ? cells.map((d) => `${d}${forDay(d)?.meal_id ?? ""}`).join(",") : "";
  // Moved tiles are picked up and set down (a 4% lift), so a swap reads as two meals trading places.
  useFlipList(boardRef, flipKey, { lift: 0.04 });

  // The order the open reveal plays in: week order.
  const orderKey = cells.join(",");
  const hasData = !!data;
  const filledKey = data ? data.weekMeals.filter((m) => m.slot === slot).map((m) => m.day).join(",") : "";

  // Each time week data arrives: the first time in this page session the pinboard reveals, and a dinner that just
  // landed on a day (added here, or by the other phone) settles into it. Layout effect: the classes are on before the first paint.
  useLayoutEffect(() => {
    if (!hasData) return;
    const filled = filledKey === "" ? [] : filledKey.split(",");
    const marked = takeSettle();
    const order = orderKey.split(",").filter((k) => k !== "");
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

  // The week that was just turned away from slides out from under this one, before the first paint.
  useLayoutEffect(() => {
    if (!hasData) return;
    arrive();
    // Dinners just taken from the plan fly to their days: the small photos on a phone, the rows on a laptop.
    putDown((d) => {
      const i = orderKey.split(",").indexOf(d);
      return document.querySelector<HTMLElement>(`[data-testid="day-strip"] li:nth-child(${i + 1}) [data-photo-state]`) ?? photoBoxOf(d as Day);
    });
    // Once, as the week appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasData]);

  // The other week's leading photo, ready to come over with a finger.
  const heroRef = useRef<HTMLDivElement>(null);
  const aheadPhoto = useRef<HTMLImageElement | null>(null);
  const otherPick = nextWeek ? null : nextWeekStart(household);
  useTurnByHand(
    heroRef,
    nextWeek ? -1 : 1,
    () => (aheadPhoto.current?.complete && aheadPhoto.current.naturalWidth > 0 ? aheadPhoto.current : null),
    () => window.history.replaceState(null, "", withWeek("/week", otherPick)),
    !wide && hasData,
  );
  // One photo ahead of time, once the other week has been read; the rest wait until they are asked for.
  useEffect(() => {
    if (ahead > 0) loadAhead();
    // Only a fresh read of the other week asks for its photo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ahead]);
  function loadAhead() {
    const other = heldWeeks?.get(otherPick ?? thisWeekStart(household)) as WeekData | undefined;
    if (!other) return;
    const night = otherPick ? days.find((d) => other.weekMeals.some((m) => m.day === d && m.slot === slot)) : days.find((d) => dinnerDate(other.week.week_start, d) === today);
    const meal = other.meals.get(other.weekMeals.find((m) => m.day === night && m.slot === slot)?.meal_id ?? "");
    const src = meal && photoVerdict("hero", meal.photo_width) === "ok" ? other.photos[meal.id] : null;
    if (!src) {
      aheadPhoto.current = null;
      return;
    }
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.src = src;
    aheadPhoto.current = img;
  }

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
  async function openDinner(d: Day, tapped?: HTMLElement | null) {
    // A second tap before the sheet is there (a double tap) does nothing; a tap while a transition plays is still a tap.
    if (open || pending.current) return;
    setNotice(null);
    openedFrom.current = tapped ?? null;
    // A leftovers night opens its own sheet, which has no photo to grow into: it just slides up.
    const leftoverNight = forDay(d);
    const from = leftoverNight && isLeftover(leftoverNight) ? null : photoBoxOf(d, tapped);
    if (!from || prefersReducedMotion() || !supportsViewTransitions()) {
      setGrown(false);
      setOpenDay(d);
      return;
    }
    const id = ++flight.current;
    const name = nameAt(tapped ?? null);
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
          arrivePage(name);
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
    // The page fades away under its photo, which goes back into its day.
    const page = document.querySelector<HTMLElement>('dialog[open] [data-testid="sheet-panel"]');
    if (page && supportsViewTransitions() && !prefersReducedMotion()) page.style.viewTransitionName = "meal-page";
    try {
      await morph({
        from: document.querySelector<HTMLElement>("[data-sheet-photo]"),
        to: () => photoBoxOf(d, openedFrom.current),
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
        const back = openedFrom.current?.isConnected ? openedFrom.current : document.querySelector<HTMLElement>(`[data-testid="day-row-${d}"] button`);
        back?.focus({ preventScroll: true });
      }
    }
  }

  const demote = (id: string) => setDemoted((prev) => new Set(prev).add(id));

  const row = (d: Day) => {
    const info = dayInfo(d);
    return (
      <DayRow
        day={d}
        tonight={d === tonight}
        busy={busyDays.includes(d)}
        slot={slot}
        dinner={
          info && {
            name: info.name,
            photo: info.photo,
            preview: info.meal.photo_preview,
            width: info.meal.photo_width,
            pick: info.pick,
            note: info.tileNote,
            lines: info.lines,
            minutes: info.minutes ? formatMinutes(info.minutes) : null,
          }
        }
        onOpen={() => void openDinner(d, document.querySelector<HTMLElement>(`[data-testid="day-row-${d}"] button`)).catch(() => {})}
        imgRef={info ? widthRef(info.meal.id) : undefined}
      />
    );
  };

  /** A photo for tonight's dinner, from the page itself (its own page has Change photo too). */
  async function addTonightPhoto(file: File | undefined) {
    if (!file || !leadInfo) return;
    const id = leadInfo.meal.id;
    setSavingPhoto(true);
    setNotice(null);
    try {
      const path = await uploadMealPhoto(sb, household.id, id, await resizeForUpload(file));
      await setMealPhoto(sb, id, { path });
      setDemoted((prev) => new Set([...prev].filter((x) => x !== id)));
      await reload();
    } catch {
      setNotice("We couldn’t save that photo. Try again.");
    } finally {
      setSavingPhoto(false);
    }
  }

  // How dinners went is asked on this week only.
  const verdict = !nextWeek && data && card && data.people.length > 0 && (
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
        );

  const canRepeat = !!data?.lastWeek && data.lastWeek.count > 0;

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
      else setNotice(sayWeek("Nothing to copy: last week has no dinners for the nights still open."));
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
        totalCents={totals.totalCents}
        targetCents={household.budget_cents}
        cushionCents={household.cushion_cents}
        exact={!!household.kroger_location_id && list.safewayCounted === 0}
        missing={totals.missingEstimates}
        rollFrom={rollFrom}
        pending={list.loading && !keptTotal}
        extraNote={safewayNote(list.safewayCounted)}
        totalTestId="week-total"
      />
      <ButtonLink variant="main" href={weekHref("/list")} onClick={sendToList} className="wide:w-[270px]! wide:shrink-0">
        Build shopping list
      </ButtonLink>
    </>
  );
  const nightLines = (
    <>
      {data && <BusyLine days={busyDays} weekDays={days} onOpen={() => setBusyOpen(true)} />}
      <UseUpLine foods={list.raw ? (list.raw.useUp ?? []) : null} />
      {/* The ad week ends before most of next week does. */}
      {!nextWeek && <SalesLine household={household} people={data?.people ?? null} />}
    </>
  );

  // Under the photo: on a phone after the strip, on a laptop on the photo's own page.
  const tonightWords = data && lead && (
      <section aria-label={tonight ? "Tonight" : "First up"} data-testid={tonight ? "tonight" : "first-up"} className="bk-gutter flex flex-col gap-3 pt-1 wide:px-0! wide:pt-0">
        {leadInfo ? (
          <>
            <div>
              <p data-testid="tonight-line" className="text-small text-ink-soft">
                {/* With no pick this is one string, never pieces: the week turn takes plain text apart and puts it back. */}
                {leadInfo.pick ? (
                  <>
                    <strong className="font-bold text-accent">{`${leadWhen}, ${leadInfo.pick}`}</strong>
                    {leadParts.map((part) => `, ${part}`).join("")}
                  </>
                ) : (
                  [leadWhen, ...leadParts].join(", ")
                )}
              </p>
              {!cover && (
                <h2 data-testid="tonight-name" className="mt-0.5 break-words font-display text-tonight text-ink">
                  {leadInfo.name}
                </h2>
              )}
            </div>
            <AllergyBox flags={leadInfo.flags} people={data.people} className="" />
            <div className="flex gap-2">
              <Button
                variant="ghost"
                className="flex-1"
                onClick={() => void openDinner(lead, document.querySelector<HTMLElement>('[data-testid="tonight-photo"]')).catch(() => {})}
              >
                {leadInfo.leftover ? "See the leftovers" : "Open the recipe"}
              </Button>
              {!leadInfo.leftover &&
                (cover ? (
                  <label className={`${ghostButton} bk-focus-within flex-1 cursor-pointer`}>
                    {savingPhoto ? "Saving…" : "Add a photo"}
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      aria-label="Add a photo"
                      disabled={savingPhoto}
                      onChange={(e) => {
                        void addTonightPhoto(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                ) : (
                  <ButtonLink variant="soft" className="w-28 shrink-0" href={weekHref(`/week/add?day=${lead}&slot=${slot}`)} aria-label={tonight ? "Swap tonight’s dinner" : `Swap ${dayName(lead)}’s dinner`}>
                    Swap
                  </ButtonLink>
                ))}
            </div>
          </>
        ) : (
          <ButtonLink variant="ghost" href={weekHref(`/week/add?day=${lead}&slot=${slot}`)}>
            {busyDays.includes(lead) ? "Find something quick for tonight" : "Find something for tonight"}
          </ButtonLink>
        )}
      </section>
  );

  return (
    <section data-live={live ? "on" : undefined} data-split className="flex flex-1 flex-col">
      <div className={leftPage} style={plate(cover ? null : leadInfo?.meal.photo_width).page}>
        <TonightPhoto
          ref={heroRef}
          onTouch={loadAhead}
          name={leadInfo ? (leadInfo.leftover ? `Leftovers: ${leadInfo.meal.name}` : leadInfo.name) : null}
          loading={!data && !error}
          photo={leadInfo?.photo ?? null}
          preview={leadInfo?.meal.photo_preview}
          width={leadInfo?.meal.photo_width}
          credit={leadInfo && !leadInfo.meal.photo_path ? leadInfo.meal.photo_credit : null}
          cover={cover}
          open={allOpen ? "Next week is open" : null}
          onDemote={() => leadInfo && demote(leadInfo.meal.id)}
          imgRef={leadInfo ? widthRef(leadInfo.meal.id) : undefined}
        >
          {!wide && (
            <>
              <IconButton onPhoto size={22} icon={History} label={sayWeek("Repeat last week")} disabled={!canRepeat} onClick={() => setConfirming(true)} />
              <IconButton onPhoto size={22} icon={Mic} label="Talk to Basket" disabled={!data} onClick={() => setTalking(true)} />
            </>
          )}
        </TonightPhoto>
        {wide && tonightWords && <div className={underPlate}>{tonightWords}</div>}
      </div>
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

      <div className="flex flex-col gap-3 pt-4 wide:gap-4">
        <header className="ml-[var(--bk-safe-left)] mr-[var(--bk-safe-right)] flex flex-wrap items-center justify-between gap-x-2 wide:gap-y-3 wide:border-b wide:border-ink wide:pb-3">
          <div className="min-w-0">
            <WeekSwitch household={household} as="h1" big={wide} />
          </div>
          {wide ? (
            <div className="flex flex-wrap gap-2 [&>*]:min-h-11 [&>*]:min-w-11 [&>*]:px-3 [&>*]:text-small">
              <Button variant="soft" aria-label={sayWeek("Repeat last week")} disabled={!canRepeat} onClick={() => setConfirming(true)}>
                <Icon icon={History} size={18} />
              </Button>
              <Button variant="soft" aria-label="Talk to Basket" disabled={!data} onClick={() => setTalking(true)}>
                <Icon icon={Mic} size={18} />
              </Button>
              {openCount > 0 && (
                <ButtonLink variant="soft" href={weekHref("/week/plan")} data-testid="plan-week">
                  <Icon icon={CalendarPlus} size={18} />
                  Plan {openCount} {openCount === 1 ? "night" : "nights"}
                </ButtonLink>
              )}
            </div>
          ) : (
            openCount > 0 && !allOpen && (
              <Link href={weekHref("/week/plan")} data-testid="plan-week" className={`${quietLink} -my-2.5 text-accent!`}>
                <span>
                  Plan {openCount} {openCount === 1 ? "night" : "nights"}
                </span>
                <Icon icon={ChevronRight} size={16} className="max-[389px]:hidden" />
              </Link>
            )
          )}
        </header>

        {/* The live region stays mounted, so a notice put into it is read out. */}
        <div role="status" data-testid="week-status" className="empty:-mt-2 wide:empty:-mt-4">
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
            <div className="bk-gutter">
              <div data-testid="week-notice" className="flex items-center gap-2 rounded-md bg-sunk py-1 pl-3 pr-1 text-small text-ink">
                <p className="min-w-0 flex-1">{notice}</p>
                <IconButton icon={X} size={18} label="Dismiss" onClick={() => setNotice(null)} />
              </div>
            </div>
          )}
        </div>

        {/* The same shapes the week will have, so nothing jumps when it comes. */}
        {!data && !error && (
          <div aria-hidden="true" className="bk-gutter flex flex-col gap-4 wide:hidden">
            <div className="grid grid-cols-7 gap-[var(--bk-strip-gap)] pb-6">
              {days.map((d) => (
                <span key={d} className="bk-skeleton aspect-square rounded-sm" />
              ))}
            </div>
            <SkeletonLines lines={2} size="small" />
            <div className="bk-skeleton h-28 rounded-md" />
            <div className="bk-skeleton h-12 rounded-md" />
            <div className="bk-skeleton h-28 rounded-md" />
          </div>
        )}
        {!wide && data && (
          <div className="bk-gutter">
            <DayStrip
              days={days.map((day) => {
                const info = dayInfo(day);
                return {
                  day,
                  dinner: info && { name: info.meal.name, photo: info.photo, preview: info.meal.photo_preview, width: info.meal.photo_width },
                };
              })}
              tonight={tonight}
              slot={slot}
              onOpen={(d, from) => void openDinner(d, from).catch(() => {})}
            />
          </div>
        )}

        {!wide && allOpen && (
          <section aria-label="Next week" data-testid="next-week-open" className="bk-gutter pt-1 flex flex-col gap-3">
            <p className="text-body text-ink">
              Plan and shop ahead. On {dayName(household.week_start as Day)} it becomes this week by itself, with everything you ticked.
            </p>
            <div className="flex flex-col gap-2">
              <ButtonLink variant="main" href={weekHref("/week/plan")} data-testid="plan-week">
                Plan next week
              </ButtonLink>
              {canRepeat && (
                <Button variant="ghost" onClick={() => setConfirming(true)}>
                  Repeat this week
                </Button>
              )}
            </div>
          </section>
        )}

        {!wide && tonightWords}

        {!nextWeek && <PrepCard household={household} sb={sb} changes={changes} />}
        {!wide && data && !allOpen && <div data-testid="week-budget" className="bk-gutter"><div className="flex flex-col gap-2 border-t border-line pt-3">{budget}</div></div>}

        {!wide && verdict}

        <section aria-label="Dinners" className="bk-gutter wide:-mt-4">
          {error && !data ? (
            <ErrorBanner message={sayWeek("Couldn’t load this week.")} actionLabel="Try again" onAction={() => void reload()} />
          ) : !data ? (
            <div className="flex flex-col gap-6 pt-4">
              {[0, 1, 2, 3].map((i) => (
                <SkeletonLines key={i} lines={2} size="body" />
              ))}
              <Loading label={sayWeek("Loading this week")} />
            </div>
          ) : (
            <>
              {!wide && <h2 className="font-display text-title text-ink">All seven nights</h2>}
              <div ref={boardRef} className="divide-y divide-line">
                {cells.map((d) => {
                  const { className, ...rest } = revealProps(d);
                  return (
                    <div
                      key={d}
                      data-testid={`day-row-${d}`}
                      data-flip-key={d}
                      {...rest}
                      data-tonight={d === tonight ? "on" : undefined}
                      className={`bg-ground ${className} ${settling.has(d) ? "bk-settle" : ""}`}
                    >
                      {row(d)}
                    </div>
                  );
                })}
              </div>
              {wide && (
                <div data-testid="week-budget" className="flex items-center justify-between gap-6 border-t border-line py-4">
                  {budget}
                </div>
              )}
            </>
          )}
          {data && (
            <div className={`${wide ? "" : "mt-2"} border-t border-line pt-2`}>
              {nightLines}
              <div className="flex min-h-11 items-center justify-between gap-2 text-small">
                <p className="min-w-0 text-ink-soft">{servings !== null && `Feeds about ${servings}`}</p>
                <Link href="/household" className={`${quietLink} shrink-0 pl-2`}>
                  Who’s eating
                </Link>
              </div>
            </div>
          )}
        </section>
        {wide && verdict}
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

      <div className="mt-auto pb-6" />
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
          sides={besideOf(open)}
          photos={data.photos}
          mealNames={mealNames}
          weekDays={days}
          busyDays={busyDays}
          tonight={tonight}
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
          message={`Added ${copied.length} ${copied.length === 1 ? "dinner" : "dinners"} from ${sayWeek("last week")}`}
          tone="ok"
          action={{ label: "Undo", onAction: () => void undoRepeat() }}
          ms={8000}
          onDone={() => setCopied(null)}
          testId="repeat-undo"
          focusAction
        />
      )}

      {confirming && (
        <Sheet label={sayWeek("Repeat last week")} title={sayWeek("Repeat last week")} onClose={() => setConfirming(false)}>
          <div className="flex flex-col gap-3 px-4 pb-4">
            <p className="text-body font-semibold">{sayWeek("Copy last week’s dinners into this week’s open nights? What’s already planned stays.")}</p>
            {copyError && (
              <p role="alert" className="text-small font-semibold text-error">
                {sayWeek("We couldn’t copy last week. Try again.")}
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

"use client";

import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNextWeek } from "@/components/week/WeekScope";
import { useWeekHref, useWeekPick } from "@/components/useWeekPick";
import { RecipePage, draftFlags } from "@/components/add-meal/RecipePage";
import { PasteTab } from "@/components/add-meal/PasteTab";
import { SearchTab } from "@/components/add-meal/SearchTab";
import { useStoreSales } from "@/components/sales/useStoreSales";
import { draftFromOption, messageFor } from "@/components/add-meal/api";
import { FamilyLiked } from "@/components/add-meal/FamilyLiked";
import { BusyBanner } from "@/components/busy/BusyBanner";
import { readBusy } from "@/lib/db/queries/busy";
import { listUseUp } from "@/lib/db/queries/use-up";
import { busyDays, cleanDays } from "@/lib/domain/busy";
import type { RecipeDraft } from "@/lib/ai/schemas";
import { createBrowserClient } from "@/lib/db/client";
import { listPeople } from "@/lib/db/queries/household";
import { listAlwaysHave } from "@/lib/db/queries/list";
import { AllergySwapError, getMeals, listMealsBySource, saveMeal, setMealPhoto } from "@/lib/db/queries/meals";
import { listDinnerDates, listVerdicts } from "@/lib/db/queries/verdicts";
import { cookedNights } from "@/lib/domain/leftovers";
import { weekEntries } from "@/lib/list/entries";
import { addSides, NightGoneError } from "@/lib/db/queries/sides";
import { findWeek, getOrCreateWeek, listWeekMeals, setWeekMeal } from "@/lib/db/queries/weeks";
import type { Household, MealRow } from "@/lib/db/rows";
import { ingredientNames } from "@/lib/domain/flags";
import { householdServings } from "@/lib/domain/portions";
import { madeLines } from "@/lib/domain/verdicts";
import type { Meal, Person } from "@/lib/domain/types";
import { todayIn, type Day } from "@/lib/domain/weeks";
import { markSettle } from "@/lib/motion/settle";
import { watchPeople } from "@/lib/people-watch";
import { clearDraft, loadDraft, saveDraft } from "@/lib/drafts";
import { blankDraft, matchedWords, parseSavedAddMeal, typedServings, type AddMealTab, type SavedAddMeal } from "@/lib/add-meal-saved";
import { morph } from "@/lib/motion/view-transition";
import { resizeForUpload, uploadMealPhoto } from "@/lib/photos/upload";
import { subscribeHousehold } from "@/lib/realtime";
import { weekFoods } from "@/lib/recipes/search/overlap";
import type { RecipeOption } from "@/lib/recipes/search/provider";
import { Mic, Plus, Search } from "lucide-react";
import { AddRecipeSheet } from "@/components/AddRecipeSheet";
import { UseWhatYouHave } from "@/components/add-meal/UseWhatYouHave";
import { useOffline } from "@/components/verdicts/useDinnerToAsk";
import { useStoreSetup } from "@/components/StoreSetup";
import { krogerStore } from "@/lib/kroger/banner";
import { addFood, removeFood } from "@/lib/use-up/actions";
import { Icon } from "@/components/ui/Icon";
import { Button, IconButton } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { TalkSheet } from "@/components/suggest/TalkSheet";
import { ErrorBanner } from "@/components/ui/states";
import { barBottom } from "@/lib/ui";
import { dayName } from "@/lib/week/format";
import { weekStartOf } from "@/lib/week/pick";

const NOTHING: string[] = [];

type Tab = Exclude<AddMealTab, "favorites">;

const draftKey = (weekStart: string, day: Day | null, end: string): string => (day ? `add-meal:${weekStart}:${day}:${end}` : "add-meal:recipes");

export function AddMealScreen({
  household,
  day,
  slot,
  initialQuery,
  searchNow = false,
  sideOf = null,
  way = "search",
}: {
  household: Household;
  /** The night it is for; null adds it to Recipes only. */
  day: Day | null;
  slot: string;
  /** A search a link typed in (Use it up): it fills the box and keeps the Search tab, but nothing searches until Search is tapped. */
  initialQuery?: string;
  /** Talk to Basket's new idea (run=1): search the link's words straight away, as the spec asks. */
  searchNow?: boolean;
  /** The night (its week_meals row) this is a side for. What is picked goes beside that dinner and never replaces it. */
  sideOf?: string | null;
  /** What it opens on, from Recipes: search, the paste box or a name to type. */
  way?: "search" | "paste" | "type";
}) {
  const router = useRouter();
  const weekPick = useWeekPick();
  const weekHref = useWeekHref();
  const nextWeek = useNextWeek();
  const sb = useMemo(() => createBrowserClient(), []);
  // Null until the household has loaded: nothing can be added before the allergy check can run.
  const [people, setPeople] = useState<Person[] | null>(null);
  const [talking, setTalking] = useState(false);
  const [peopleFailed, setPeopleFailed] = useState(false);
  const [weekStart, setWeekStart] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(way === "search" ? "search" : "paste");
  // Typing a dinner by hand takes the paste box's place; `moved` says the person asked for this view, so its field takes focus.
  const [typing, setTyping] = useState(way === "type");
  const [moved, setMoved] = useState(way !== "search");
  // Kept from the first render: once the address drops `q`, the prop goes away but the seed must not change.
  const [seed] = useState(initialQuery);
  const [query, setQuery] = useState(seed ?? "");
  // Each bump runs the search box's words once: from a run=1 link, or a Talk to Basket new idea on this screen.
  const [autoRun, setAutoRun] = useState(seed && searchNow ? 1 : 0);
  // The foods this week wants used up; [] until read, and if the read fails.
  const [useUp, setUseUp] = useState<string[]>([]);
  // This week's sales, only when they are current: a card names the headline sale foods it uses (Task 9).
  // Destructured: the hook returns a new object each render, so the memo depends on these three only.
  const { state: salesState, current: salesCurrent, sales: saleList } = useStoreSales(household);
  const sales = useMemo(
    () => (salesState === "ready" && salesCurrent ? saleList : []),
    [salesState, salesCurrent, saleList],
  );
  const { cartChains } = useStoreSetup();
  const offline = useOffline();
  // The foods tapped under "Use what you have": the dinners below narrow to those that use them.
  const [using, setUsing] = useState<string[]>([]);
  const [alwaysHave, setAlwaysHave] = useState<string[]>([]);
  const [addRecipe, setAddRecipe] = useState(false);
  const [dishFile, setDishFile] = useState<{ file: File | null }>({ file: null });
  const [paste, setPaste] = useState("");
  const [draft, setDraft] = useState<RecipeDraft | null>(null);
  // The ingredient editor on the recipe page is open: nothing can be added until Done keeps (or Cancel drops) its rows.
  const [editing, setEditing] = useState(false);
  /** A new draft (or none): a meal with no ingredients yet (typed by hand) opens with the editor. */
  const openDraft = useCallback((next: RecipeDraft | null) => {
    setDraft(next);
    setEditing(!!next && next.ingredients.length === 0);
  }, []);
  const [saveFavorite, setSaveFavorite] = useState(true);
  // A meal typed by hand before the household loaded starts at 4 servings; once people arrive it takes the household's,
  // once. Kept beside the draft, so a reload keeps waiting. Pasted text has no source link either, so this is its own flag.
  const [servingsPending, setServingsPending] = useState(false);
  const [custom, setCustom] = useState<{ blob: Blob; url: string } | null>(null);
  const [dishPhoto, setDishPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [useDishPhoto, setUseDishPhoto] = useState(true);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [others, setOthers] = useState<{ entries: { meal: Meal; servings: number | null }[]; alwaysHave: string[] } | null>(null);
  const [needWeek, setNeedWeek] = useState(false);
  const wantWeek = useCallback(() => setNeedWeek(true), []);
  // The picked recipe's own lines, kept in memory beside the draft (never saved) so the check sees both.
  const [optionNames, setOptionNames] = useState<string[]>([]);
  // After a reload only the matched words come back ("almonds"), never the recipe's lines; they join the check.
  const [restoredWords, setRestoredWords] = useState<string[]>([]);
  const checkNames = useMemo(() => [...optionNames, ...restoredWords], [optionNames, restoredWords]);
  // What is kept beside the draft: only the words that matched someone's list. Until people load, keep what came back.
  const matched = useMemo(() => (people ? matchedWords(checkNames, people) : restoredWords), [checkNames, people, restoredWords]);
  const savedMealId = useRef<string | null>(null);
  // The tapped result: its photo and title show at once while the recipe is read, and it is the way back to its card.
  const [pending, setPending] = useState<RecipeOption | null>(null);
  const heroRef = useRef<HTMLDivElement | null>(null);
  // Bumped whenever a read is abandoned, so a late answer cannot bring the page back.
  const readToken = useRef(0);
  /** Where the results were scrolled to when a recipe opened, so closing it puts them back. */
  const resultsScroll = useRef(0);

  // A busy night starts with quick dinners only. The household's every-week list says so at once; this week's list
  // (read once the week row is found) may add the night. Nothing is stored: every visit starts with the switch on.
  const [busyNight, setBusyNight] = useState(() => day !== null && cleanDays(household.busy_days).includes(day));
  const [quickSwitch, setQuickSwitch] = useState(true);
  const quickOnly = busyNight && quickSwitch;
  const showAll = useCallback(() => setQuickSwitch(false), []);

  /** The dinner is on its night: nothing on this screen is a draft any more, however late the household is read again. */
  const finished = useRef(false);

  // A side keeps its own draft, so a dinner half-added to the same night is still there.
  const keyEnd = sideOf ? `${slot}:side` : slot;
  const key = weekStart ? draftKey(weekStart, day, keyEnd) : null;
  // "Sunday", or "next Sunday" while next week is being filled.
  const label = day === null ? "your recipes" : nextWeek ? `next ${dayName(day)}` : dayName(day);
  const home = day === null ? "/favorites" : weekHref("/week");

  useEffect(() => {
    // The week comes from the phone's clock, so it is worked out after the page loads.
    const start = weekStartOf(weekPick, { week_start: household.week_start, time_zone: household.time_zone });
    const storedKey = draftKey(start, day, keyEnd);
    const stored = loadDraft<unknown>(storedKey);
    const saved = parseSavedAddMeal(stored);
    if (stored !== null && !saved) clearDraft(storedKey);
    /* eslint-disable react-hooks/set-state-in-effect */
    if (saved) {
      // A link's search keeps the Search tab; a restored open recipe still opens over it.
      if (!seed && day !== null) setTab(saved.tab === "paste" ? "paste" : "search");
      // Text typed before the page woke up is newer than the saved draft's.
      setQuery((q) => q || saved.query);
      setPaste((p) => p || saved.paste);
      openDraft(saved.draft);
      setRestoredWords(saved.draft ? saved.matched : []);
      setSaveFavorite(saved.saveFavorite);
      setServingsPending(saved.servingsPending === true);
    }
    setWeekStart(start);
    setRestored(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [household.week_start, household.time_zone, weekPick, day, keyEnd, openDraft, seed]);

  // The link's search has seeded the box: drop it from the address, so a reload restores the person's own words.
  useEffect(() => {
    if (seed && day) router.replace(weekHref(`/week/add?day=${encodeURIComponent(day)}&slot=${encodeURIComponent(slot)}${sideOf ? `&side=${encodeURIComponent(sideOf)}` : ""}`));
  }, [seed, router, weekHref, day, slot, sideOf]);

  useEffect(() => {
    if (!weekStart || !day) return;
    let alive = true;
    (async () => {
      const week = await findWeek(sb, household.id, weekStart);
      // No week row yet: the household's own list is all there is.
      if (!week) return;
      // Its own read: a failure leaves no foods to use up and does not stop the busy read.
      void listUseUp(sb, week.id)
        .then((foods) => {
          if (alive) setUseUp(foods);
        })
        .catch(() => {});
      const lists = await readBusy(sb, household.id, week.id);
      if (alive) setBusyNight(busyDays(lists.every, lists.thisWeek).includes(day));
    })().catch(() => {
      // A failed read changes nothing.
    });
    return () => {
      alive = false;
    };
  }, [sb, household.id, weekStart, day]);

  // What is always at home is no saving when it is on sale. A failed read just leaves it in.
  useEffect(() => {
    if (sales.length === 0) return;
    let alive = true;
    listAlwaysHave(sb, household.id)
      .then((a) => alive && setAlwaysHave(a))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [sb, household.id, sales]);
  const sale = useMemo(
    () => (sales.length > 0 ? { store: krogerStore(household.kroger_location_name ?? null, cartChains).name, sales, skip: { alwaysHave, useUp } } : null),
    [sales, household.kroger_location_name, cartChains, alwaysHave, useUp],
  );

  async function changeFoods(change: (weekId: string) => Promise<{ say: string | null; foods: string[] }>): Promise<string | null> {
    if (!weekStart) return null;
    try {
      const week = await getOrCreateWeek(sb, household.id, weekStart);
      const r = await change(week.id);
      // Refused (a repeat, or the 12th went to the other phone): show what the list really holds now.
      const foods = r.say === null ? r.foods : await listUseUp(sb, week.id).catch(() => r.foods);
      setUseUp(foods);
      setUsing((u) => u.filter((f) => foods.includes(f)));
      return r.say;
    } catch {
      return "That didn’t save. Try again.";
    }
  }

  // Source link → "You’ve made this. …" for the search cards. Its own read: if it fails, cards show no made line.
  const [made, setMade] = useState<Map<string, string>>(() => new Map());
  // The household's first slot is its dinner, as on the week's card.
  const dinnerSlot = household.slots?.[0] ?? "dinner";
  useEffect(() => {
    let alive = true;
    Promise.all([
      listMealsBySource(sb, household.id),
      listVerdicts(sb, household.id),
      listDinnerDates(sb, household.id, { slot: dinnerSlot }),
    ])
      .then(([meals, verdicts, dinners]) => {
        if (alive) setMade(madeLines(meals, verdicts, dinners, todayIn(household.time_zone)));
      })
      .catch(() => {
        // No made lines; the search works as before.
      });
    return () => {
      alive = false;
    };
  }, [sb, household.id, household.time_zone, dinnerSlot]);

  const peopleWatch = useRef<{ retry: () => void } | null>(null);
  const loadPeople = useCallback(() => peopleWatch.current?.retry(), []);

  useEffect(() => {
    // An allergy added on another phone counts as soon as it arrives, and a refetch that works clears the failure message.
    const watch = watchPeople({
      load: () => listPeople(sb, household.id),
      subscribe: (onChange) => subscribeHousehold(household.id, ["people"], onChange),
      onPeople: setPeople,
      onFailed: setPeopleFailed,
    });
    peopleWatch.current = watch;
    return () => {
      peopleWatch.current = null;
      watch.stop();
    };
  }, [sb, household.id]);

  // The other dinners already planned this week (not the one being added or replaced), read only once
  // "Fits this week" is chosen.
  useEffect(() => {
    if (!weekStart || !needWeek) return;
    let alive = true;
    (async () => {
      const week = await findWeek(sb, household.id, weekStart);
      const rows = week ? (await listWeekMeals(sb, week.id)).filter((r) => !(r.day === day && r.slot === slot)) : [];
      const [meals, alwaysHave] = await Promise.all([
        getMeals(sb, [...new Set(cookedNights(rows).map((r) => r.meal_id))]),
        listAlwaysHave(sb, household.id),
      ]);
      const byId = new Map(meals.map((m) => [m.id, m]));
      const entries = weekEntries(rows, byId);
      if (alive) setOthers({ entries, alwaysHave });
    })().catch(() => {
      // Without the week, "Fits this week" just keeps the most-loved order.
    });
    return () => {
      alive = false;
    };
  }, [sb, household.id, weekStart, day, slot, needWeek]);

  const week = useMemo(
    () =>
      others && people && people.length > 0
        ? { foods: weekFoods(others.entries, people, others.alwaysHave), otherMeals: others.entries.length }
        : null,
    [others, people],
  );

  useEffect(() => {
    if (!key || !restored || finished.current) return;
    if (!query && !paste && !draft) clearDraft(key);
    else saveDraft(key, { tab, query, paste, draft, saveFavorite, matched, servingsPending } satisfies SavedAddMeal);
  }, [key, restored, tab, query, paste, draft, saveFavorite, matched, servingsPending]);

  // The household arrived after a meal was typed by hand: its amounts were typed for this family, so it takes the
  // family's servings (and is not scaled). Only once; the amounts already typed are left as they are.
  useEffect(() => {
    if (!servingsPending || !people || !draft) return;
    /* eslint-disable react-hooks/set-state-in-effect */
    setDraft({ ...draft, baseServings: typedServings(householdServings(people)) });
    setServingsPending(false);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [servingsPending, people, draft]);

  useEffect(() => {
    if (!custom) return;
    return () => URL.revokeObjectURL(custom.url);
  }, [custom]);

  useEffect(() => {
    if (!dishPhoto) return;
    return () => URL.revokeObjectURL(dishPhoto.url);
  }, [dishPhoto]);

  // A photo they changed by hand wins; otherwise the one they found the dish with, unless they unticked it.
  const mine = custom ?? (dishPhoto && useDishPhoto ? dishPhoto : null);

  function show(next: "search" | "paste" | "type") {
    setTab(next === "search" ? "search" : "paste");
    setTyping(next === "type");
    setMoved(true);
    if (next !== "search") setDishPhoto(null);
    window.scrollTo(0, 0);
  }

  function searchFor(words: string) {
    setTab("search");
    setQuery(words);
    setAutoRun((n) => n + 1);
    window.scrollTo(0, 0);
  }

  function foundWithPhoto(blob: Blob | null) {
    setDishPhoto(blob ? { blob, url: URL.createObjectURL(blob) } : null);
    setUseDishPhoto(true);
  }

  function startOver() {
    readToken.current += 1;
    setPending(null);
    setPicking(false);
    openDraft(null);
    setServingsPending(false);
    setOptionNames([]);
    setRestoredWords([]);
    setCustom(null);
    setError(null);
    savedMealId.current = null;
  }

  async function pick(option: RecipeOption, img: HTMLImageElement | null) {
    if (picking) return;
    const token = ++readToken.current;
    setPicking(true);
    setError(null);
    resultsScroll.current = window.scrollY;
    // The recipe page opens at once; its photo grows from the card's.
    void morph({
      from: img,
      to: () => heroRef.current,
      update: () => {
        if (readToken.current !== token) return;
        flushSync(() => setPending(option));
        window.scrollTo(0, 0);
      },
    }).catch(() => {});
    try {
      const next = await draftFromOption(option);
      if (readToken.current !== token) return;
      openDraft(next);
      setServingsPending(false);
      setOptionNames(ingredientNames(option));
      setRestoredWords([]);
      setCustom(null);
      savedMealId.current = null;
      setPending((p) => p ?? option);
    } catch (e) {
      if (readToken.current !== token) return;
      setPending(null);
      setError(messageFor(e));
      setPicking(false);
      // A page still on its way in must not open after the failure.
      readToken.current += 1;
    } finally {
      if (readToken.current === token) setPicking(false);
    }
  }

  /** Back to the results; the photo shrinks into its card when the card can be found again. */
  function dismiss() {
    const url = pending?.url;
    const from = heroRef.current;
    if (!url || !from) {
      flushSync(startOver);
      window.scrollTo(0, resultsScroll.current);
      return;
    }
    void morph({
      from,
      to: () => document.querySelector<HTMLElement>(`[data-option-url="${CSS.escape(url)}"]`),
      update: () => {
        flushSync(startOver);
        // The results are back where they were when the recipe was opened.
        window.scrollTo(0, resultsScroll.current);
      },
    }).catch(() => {});
  }

  function forget() {
    finished.current = true;
    if (key) clearDraft(key);
  }

  async function putOnDay(mealId: string) {
    if (!day) {
      forget();
      router.replace(`/favorites/recipe?meal=${mealId}`);
      return;
    }
    if (sideOf) {
      await addSides(sb, household.id, sideOf, [mealId]);
      forget();
      router.push(weekHref("/week"));
      return;
    }
    const week = await getOrCreateWeek(sb, household.id, weekStart as string);
    await setWeekMeal(sb, week.id, day, slot, mealId);
    forget();
    markSettle(day);
    router.push(weekHref("/week"));
  }

  async function addDraft() {
    if (!draft || !weekStart || !people || adding) return;
    setAdding(true);
    setError(null);
    try {
      if (!savedMealId.current) {
        const meal = await saveMeal(sb, household.id, { ...draft, isFavorite: saveFavorite, ...(sideOf ? { isSide: true } : {}) });
        savedMealId.current = meal.id;
        if (mine) {
          try {
            const path = await uploadMealPhoto(sb, household.id, meal.id, mine.blob);
            await setMealPhoto(sb, meal.id, { path });
          } catch {
            // The meal is saved; the photo can be changed from the week.
          }
        }
      }
      await putOnDay(savedMealId.current);
    } catch (e) {
      setError(e instanceof AllergySwapError || e instanceof NightGoneError ? e.message : "We couldn’t add that. Try again.");
      setAdding(false);
    }
  }

  async function addFavorite(meal: MealRow) {
    if (!weekStart) return;
    try {
      await putOnDay(meal.id);
    } catch {
      setError("We couldn’t add that. Try again.");
    }
  }

  /** "Type it myself": no AI and no network, so it works at the cap, offline, and before the household has loaded. */
  function startTyped(name: string) {
    startOver();
    openDraft(blankDraft(name, people ? householdServings(people) : undefined));
    setServingsPending(people === null);
  }

  async function pickPhoto(file: File) {
    try {
      const blob = await resizeForUpload(file);
      setCustom({ blob, url: URL.createObjectURL(blob) });
    } catch {
      setError("We couldn’t use that photo. Try another one.");
    }
  }

  const showPage = !!draft || !!pending;
  const hasAllergy = useMemo(
    () => !!draft && !!people && draftFlags(draft, people, checkNames).some((f) => f.kind === "allergy"),
    [draft, people, checkNames],
  );
  // Nothing can be added until the recipe and the household (for the allergy check) have both arrived,
  // and a meal typed by hand has at least one ingredient.
  // and the ingredient editor is closed (rows typed there count only once Done keeps them).
  const cantAdd = !draft || draft.ingredients.length === 0 || !weekStart || people === null || editing;
  const editHint = showPage && !!draft && editing;

  return (
    <section className="flex flex-1 flex-col">
      <ScreenHeader
        title={
          showPage
            ? day === null
              ? "New recipe"
              : sideOf
              ? nextWeek
                ? `Next ${dayName(day)}’s side`
                : `${label} side`
              : nextWeek
                ? `Next ${dayName(day)}’s dinner`
                : `${label} dinner`
            : day === null
              ? tab === "search" ? "Find a recipe" : typing ? "Type a recipe" : "Paste a recipe"
            : tab === "search"
              ? sideOf
                ? "What goes with it?"
                : `What sounds good ${label}?`
              : typing
                ? sideOf
                  ? "Type a side"
                  : "Type a dinner"
                : "Paste a recipe"
        }
        size={showPage ? "title" : "display"}
        stacked={!showPage}
        back={{ href: home, label: "Close" }}
      />
      {talking && day && (
        <TalkSheet
          people={people}
          night={day}
          onPutFavorite={async (mealId) => {
            if (!weekStart) throw new Error("week not ready");
            await putOnDay(mealId);
          }}
          onNewIdea={(title) => {
            setTalking(false);
            searchFor(title);
          }}
          onClose={() => setTalking(false)}
        />
      )}

      {/* Paste ignores the switch, so the banner only shows on Search. */}
      {!showPage && day && busyNight && tab !== "paste" && (
        <div className="bk-gutter">
          <BusyBanner day={day} on={quickSwitch} onChange={setQuickSwitch} />
        </div>
      )}

      <div hidden={showPage}>
        <div hidden={tab !== "search"}>
          <SearchTab
            query={query}
            onQuery={setQuery}
            hideResults={!!draft || !!pending}
            week={week}
            people={people}
            made={made}
            useUp={useUp}
            sales={sales}
            onNeedWeek={wantWeek}
            picking={picking}
            onPick={(o, img) => void pick(o, img)}
            onSearchStart={startOver}
            onDishPhoto={foundWithPhoto}
            quickOnly={quickOnly}
            onShowAll={showAll}
            autoRun={autoRun}
            dishFile={day && !sideOf ? dishFile : null}
            // Not until the family has loaded: Talk's cards need the allergy check (review I1).
            mic={day && <IconButton icon={Mic} size={22} label="Talk to Basket" disabled={people === null} onClick={() => setTalking(true)} />}
            idle={day && (
              <>
              {!sideOf && !query.trim() && (
                <UseWhatYouHave
                  foods={useUp}
                  picked={using}
                  onToggle={(f) => setUsing((u) => (u.includes(f) ? u.filter((x) => x !== f) : [...u, f]))}
                  onAdd={(typed) => changeFoods((weekId) => addFood(sb, { householdId: household.id, weekId, foods: useUp, typed, offline }))}
                  onRemove={(food) => changeFoods((weekId) => removeFood(sb, { weekId, foods: useUp, food, offline }))}
                  offline={offline}
                />
              )}
              <FamilyLiked
                household={household}
                people={people}
                query={query}
                addLabel={(m) => `Add ${m.name} to ${label}`}
                anywayLabel={`Add to ${label} anyway`}
                onAdd={addFavorite}
                quickOnly={quickOnly}
                onShowAll={showAll}
                using={query.trim() ? NOTHING : using}
                onSearchUsing={() => searchFor(using.join(" "))}
                sale={sideOf ? null : sale}
              />
              </>
            )}
          />
        </div>
        {tab === "paste" && (
          <PasteTab
            value={paste}
            onChange={setPaste}
            onDraft={openDraft}
            onStart={startOver}
            onTyped={startTyped}
            typing={typing}
            focusFirst={moved}
          />
        )}
      </div>

      {showPage && (
        <RecipePage
          draft={draft}
          pending={pending}
          people={people ?? []}
          photoSrc={mine?.url ?? null}
          onPhoto={(f) => void pickPhoto(f)}
          dishPhoto={tab === "search" && dishPhoto ? { checked: useDishPhoto, onChange: setUseDishPhoto } : null}
          onDismiss={dismiss}
          onIngredients={(ingredients) => draft && setDraft({ ...draft, ingredients })}
          onChanges={(personChanges) => draft && setDraft({ ...draft, personChanges })}
          optionNames={checkNames}
          editing={editing}
          onEditing={setEditing}
          servingsPending={servingsPending}
          saveFavorite={saveFavorite}
          onSaveFavorite={setSaveFavorite}
          heroRef={heroRef}
        />
      )}
      {peopleFailed && (
        <div className="bk-gutter mt-3">
          <ErrorBanner message="Couldn’t check allergies. Try again." actionLabel="Retry" onAction={loadPeople} />
        </div>
      )}
      {error && (
        <div className="bk-gutter mt-3">
          <ErrorBanner message={error} />
        </div>
      )}

      <div className="mt-auto" />
      {!showPage && day && (
        <div className={`${barBottom} mt-6`}>
          {tab === "search" ? (
            <Button variant="ghost" onClick={() => setAddRecipe(true)}>
              <Icon icon={Plus} size={18} />
              Add a recipe
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => show("search")}>
              <Icon icon={Search} size={18} />
              Back to search
            </Button>
          )}
        </div>
      )}
      {addRecipe && day && (
        <AddRecipeSheet
          // A photographed recipe is saved as a dinner, so it isn't offered while a side is being picked.
          photo={sideOf ? undefined : { href: weekHref(`/favorites/photograph?day=${encodeURIComponent(day)}&slot=${encodeURIComponent(slot)}`) }}
          paste={{ onClick: () => { setAddRecipe(false); show("paste"); } }}
          type={{ onClick: () => { setAddRecipe(false); show("type"); } }}
          onDish={sideOf ? undefined : (file) => { setAddRecipe(false); setDishFile({ file }); }}
          onClose={() => setAddRecipe(false)}
        />
      )}
      {showPage && (
        <div className={barBottom}>
          {editHint && (
            <p id="add-edit-hint" className="mb-2 text-small text-ink-soft">
              Tap Done to keep your changes.
            </p>
          )}
          {hasAllergy ? (
            <div className="grid gap-2">
              <Button variant="main" onClick={dismiss}>
                {day === null ? "Pick a different recipe" : sideOf ? "Pick a different side" : "Pick a different dinner"}
              </Button>
              <Button
                variant="ghost"
                disabled={cantAdd}
                aria-describedby={editHint ? "add-edit-hint" : undefined}
                busy={adding}
                busyLabel="Adding…"
                onClick={() => void addDraft()}
              >
                Add to {label} anyway
              </Button>
            </div>
          ) : (
            <Button
              variant="main"
              disabled={cantAdd}
              aria-describedby={editHint ? "add-edit-hint" : undefined}
              busy={adding}
              busyLabel="Adding…"
              onClick={() => void addDraft()}
            >
              Add to {label}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

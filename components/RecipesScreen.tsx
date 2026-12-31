"use client";

import Link from "next/link";
import { isFamilyRecipe } from "@/lib/cards/card";
import { tabWord } from "@/lib/ui";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Bookmark, Camera, ChevronRight, Link as LinkIcon, PencilLine, Plus, Search, type LucideIcon } from "lucide-react";
import { FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { fillFacts, mealsNeedingFacts } from "@/lib/list/facts-client";
import { fillPrep } from "@/lib/list/prep-client";
import { ensureLarger } from "@/lib/photos/ensure-larger";
import { ensurePreviews } from "@/lib/photos/ensure-previews";
import { Sheet } from "@/components/Sheet";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { TextField } from "@/components/ui/Field";
import { EmptyState, ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { createBrowserClient } from "@/lib/db/client";
import { writesSoFar } from "@/lib/db/writes";
import { keptFavorites } from "@/lib/favorites-kept";
import { listItemStores, listPrices } from "@/lib/db/queries/list";
import { filterFavorites, rememberLinks, toMeal } from "@/lib/db/queries/meals";
import { readHistory, readMeals, type Favorites, type History } from "@/lib/favorites-read";
import { useFirst, type First } from "@/lib/first";
import type { Household, MealRow } from "@/lib/db/rows";
import type { Store } from "@/lib/domain/list";
import { scaleMeal } from "@/lib/domain/scaling";
import { lastHad, latestAnswer, mealLine, orderFavorites } from "@/lib/domain/verdicts";
import { todayIn } from "@/lib/domain/weeks";
import type { Person } from "@/lib/domain/types";
import { favoritesCosts, storeFor, toPriceMap, type PriceRow } from "@/lib/list/prices";
import { useStoreSetup } from "@/components/StoreSetup";
import { singleFlight } from "@/lib/list/single-flight";
import { subscribeHousehold } from "@/lib/realtime";
import type { Flag } from "@/lib/domain/flags";
import { formatMinutes } from "@/lib/week/format";

type Chip = "all" | "favorites" | "family" | "vegetarian" | "under15";

const WAYS: { icon: LucideIcon; name: string; about: string; href: string }[] = [
  { icon: Search, name: "Find one online", about: "Search by dish or ingredient", href: "/favorites/add?way=search" },
  { icon: Camera, name: "Take a photo", about: "A handwritten card or a cookbook page", href: "/favorites/photograph" },
  { icon: LinkIcon, name: "Paste a link", about: "Or the words of a recipe", href: "/favorites/add?way=paste" },
  { icon: PencilLine, name: "Type it in", about: "A name and what goes in it", href: "/favorites/add?way=type" },
];

/** How long the rows wait for how their dinners went. */
const HISTORY_MS = 1500;


interface Pricing {
  itemStores: Map<string, Store>;
  prices: PriceRow[];
}

/** "Everyone liked it · last had Nov 22": quiet words, with the date kept on one line. */
export function MadeLine({ strong, rest, minutes = null }: { strong: string; rest: string | null; minutes?: number | null }) {
  return (
    // Never clamped: "3 of 4 liked it · 1 didn’t try · last had Nov 3" can wrap past two lines on a narrow tile, and the
    // date must stay in view.
    <span data-testid="recipe-made" className="block text-meta text-ink-soft">
      {minutes !== null && minutes > 0 && `${formatMinutes(minutes)}, `}
      {minutes !== null && minutes > 0 ? strong.replace(/^[A-Z]/, (c) => c.toLowerCase()) : strong}
      {rest && (
        <>
          {" · "}
          <span className="whitespace-nowrap">{rest}</span>
        </>
      )}
    </span>
  );
}

/** Every dinner the household has: search, filters, and each one opens. Favorites first. */
export function RecipesScreen({
  household,
  sent = null,
}: {
  household: Household;
  /** The list as it came with the page, when the visit opened on it. */
  sent?: First<Favorites> | null;
}) {
  const sb = useMemo(() => createBrowserClient(), []);
  // Opens on what it showed a moment ago, and reads it all again.
  const first = useFirst(sent, () => true);
  const [last] = useState(() => keptFavorites.get(household.id) ?? (first?.drawn ? first.what : null));
  const [rows, setRows] = useState<MealRow[] | null>(last?.rows ?? null);
  const [photos, setPhotos] = useState<Record<string, string | null>>(last?.photos ?? {});
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [q, setQ] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [people, setPeople] = useState<Person[]>(last?.people ?? []);
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  // How dinners went. Read apart from the list: if it fails, rows keep "Made N times" in the saved order.
  const [history, setHistory] = useState<History | null | undefined>(last ? last.history : undefined); // undefined: still on its way
  // The household's first slot is its dinner, as on the week's card.
  const slot = household.slots?.[0] ?? "dinner";

  // A list that came with the page, on a screen that could not be drawn in it: here before the app's first paint.
  useLayoutEffect(() => {
    if (!first) return;
    const { rows: all, people: who, photos: links, history: went } = first.what;
    rememberLinks(all, links);
    keptFavorites.set(household.id, first.what, writesSoFar());
    /* eslint-disable react-hooks/set-state-in-effect -- one draw, before the first paint */
    setRows((r) => r ?? all);
    setPeople(who);
    setPhotos(links);
    setHistory((h) => h ?? went);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [first, household.id]);

  useEffect(() => {
    let alive = true;
    readHistory(sb, household)
      .then((went) => {
        if (!alive) return;
        setHistory(went);
        const now = keptFavorites.get(household.id);
        if (now) keptFavorites.set(household.id, { ...now, history: went }, writesSoFar());
      })
      .catch(() => {
        // The rows simply say what they said before.
        if (alive) setHistory((h) => h ?? null);
      });
    // It puts the rows in order, so they wait for it, but not long: a list never re-sorts itself under a finger.
    const enough = setTimeout(() => setHistory((h) => h ?? null), HISTORY_MS);
    return () => {
      alive = false;
      clearTimeout(enough);
    };
    // `household` is read for its id and first slot, which do not change while the screen is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb, household.id, slot, attempt]);

  // One load at a time (as on the week): changes that arrive while one is out make one more load, not one each.
  const [flight] = useState(() => singleFlight());

  useEffect(() => {
    let run = 0;
    async function loadOnce() {
      const mine = ++run;
      let shown: MealRow[] | null = null;
      const before = writesSoFar();
      try {
        const { rows: all, people: loadedPeople, photos: urls } = await readMeals(sb, household.id);
        if (mine !== run) return;
        setRows(all);
        setPeople(loadedPeople);
        setPhotos(urls);
        keptFavorites.set(household.id, { rows: all, people: loadedPeople, photos: urls, history: keptFavorites.get(household.id)?.history ?? null }, before);
        setTimeout(() => (ensurePreviews(all), ensureLarger(all)), 0); // never throws, never awaited
        shown = all;
        setError(false);
        // Only the "Under $15" chip needs these; the list still works without them.
        try {
          const [itemStores, prices] = await Promise.all([listItemStores(sb, household.id), listPrices(sb, household.id)]);
          if (mine === run) setPricing({ itemStores, prices });
        } catch {
          // Without prices the chip simply finds nothing.
        }
      } catch {
        if (mine === run) setError(true);
      }
      // Outside the try and not awaited, so a failed backfill never hides the list. Realtime brings in what it writes.
      if (shown) void fillFacts(mealsNeedingFacts(shown));
      if (shown) void fillPrep(sb, shown);
    }
    const load = () => flight.run(loadOnce);
    void load();
    const stop = subscribeHousehold(household.id, ["meals", "people"], () => void load());
    return () => {
      run++;
      stop();
    };
  }, [sb, household.id, attempt, flight]);

  const { safeway } = useStoreSetup();
  const storeOf = useMemo(
    () => (canonical: string, role: Parameters<typeof storeFor>[1]) =>
      storeFor(canonical, role, pricing?.itemStores ?? new Map(), (household.category_store ?? {}) as Record<string, unknown>, { safeway }),
    [pricing, household.category_store, safeway],
  );
  const lines = useMemo(
    () => (rows && pricing ? rows.map((r) => ({ id: r.id, lines: scaleMeal(toMeal(r), people) })) : []),
    [rows, pricing, people],
  );
  // "Under $15" uses the prices already saved and never asks anyone for more.
  const priced = useMemo(
    () => (pricing ? favoritesCosts(lines, storeOf, toPriceMap(pricing.prices)) : undefined),
    [pricing, lines, storeOf],
  );
  const costs = priced?.costs;

  const shown = useMemo(() => {
    if (!rows) return [];
    const pool = chip === "family" ? rows.filter(isFamilyRecipe) : chip === "favorites" ? rows.filter((r) => r.is_favorite) : rows;
    const narrowed = filterFavorites(pool, { q, filter: chip === "vegetarian" || chip === "under15" ? chip : undefined, costs });
    // Favorites first; within them and after them, liked first and retired last. A search or a filter keeps its own order.
    if (chip !== "all" || q.trim()) return narrowed;
    const liked = history ? orderFavorites(narrowed, history.verdicts) : narrowed;
    return [...liked.filter((m) => m.is_favorite), ...liked.filter((m) => !m.is_favorite)];
  }, [rows, q, chip, costs, history]);

  const today = useMemo(() => todayIn(household.time_zone), [household.time_zone]);

  const flagsById = useMemo(
    () => new Map<string, Flag[]>((rows ?? []).map((r) => [r.id, flagsOf(toMeal(r), people)])),
    [rows, people],
  );

  const header = (
    <ScreenHeader
      title="Recipes"
      action={
        <Button variant="ghost" className="mr-2.5" onClick={() => setAddOpen(true)}>
          <Icon icon={Plus} size={18} />
          Add a recipe
        </Button>
      }
    />
  );
  const sheet = addOpen && <AddRecipeSheet onClose={() => setAddOpen(false)} />;

  if (error && !rows) {
    return (
      <section className="flex flex-1 flex-col">
        {header}
        <div className="bk-gutter mt-3">
          <ErrorBanner
            message="Couldn’t load your recipes."
            actionLabel="Try again"
            onAction={() => {
              setError(false);
              setAttempt((n) => n + 1);
            }}
          />
        </div>
        {sheet}
      </section>
    );
  }
  const loading = !rows || history === undefined;
  const chips: { id: Chip; label: string }[] = [
    { id: "all", label: rows ? `All ${rows.length}` : "All" },
    { id: "favorites", label: "Favorites" },
    { id: "family", label: "Family" },
    { id: "vegetarian", label: "Vegetarian" },
    { id: "under15", label: "Under $15" },
  ];
  const lineOf = (m: MealRow) =>
    mealLine({
      verdict: history ? latestAnswer(history.verdicts, m.id) : null,
      lastHad: history ? lastHad(history.dinners, m.id, today) : null,
      timesPlanned: m.times_planned,
    });

  return (
    <section className="flex flex-1 flex-col pb-6">
      {header}
      {/* On a laptop the filters and the search share a line. */}
      <div className="bk-gutter flex flex-col gap-2 wide:flex-row-reverse wide:items-end wide:gap-8">
        <TextField
          label="Search your recipes"
          hideLabel
          icon={Search}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search your recipes"
          className="wide:w-80 wide:shrink-0"
        />
        <div className="bk-scroll-x -mx-4 min-w-0 px-4 wide:mx-0 wide:flex-1 wide:px-0" data-scroll-x>
          <div role="group" aria-label="Filter" className="flex w-max min-w-full gap-[var(--bk-tab-gap)] pb-px bk-underline">
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={chip === c.id}
                onClick={() => setChip(c.id)}
                className={`${tabWord} ${chip === c.id ? "border-b-accent text-ink" : "border-b-transparent text-ink-soft"}`}
              >
                {c.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {chip === "under15" && priced && priced.notPriced > 0 && (
        <p data-testid="not-priced-yet" className="bk-gutter mt-3 text-small text-ink-soft">
          {priced.notPriced} not priced yet
        </p>
      )}

      {loading ? (
        <div className="bk-gutter flex flex-col gap-6 pt-4">
          <Loading label="Loading your recipes…" />
          {[0, 1, 2, 3].map((i) => (
            <SkeletonLines key={i} lines={2} size="body" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="bk-gutter">
          <EmptyState sentence="No recipes yet. Every dinner you plan is kept here." />
          <div className="-mt-4 pb-8">
            <Button variant="ghost" onClick={() => setAddOpen(true)}>
              Add a recipe
            </Button>
          </div>
        </div>
      ) : shown.length === 0 ? (
        <p className="bk-gutter py-8 text-body text-ink">
          {q.trim()
            ? "No recipes match that."
            : chip === "family"
              ? "No family recipes yet. Photograph a handwritten card or a cookbook page, and it’s kept here with its photo."
              : chip === "favorites"
                ? "No favorites yet. Open a recipe and tap the bookmark to keep it here."
                : "No recipes match that."}
        </p>
      ) : (
        <ul className="bk-gutter wide:mt-4 wide:grid wide:grid-cols-4 wide:gap-x-[var(--bk-photo-gap)] wide:gap-y-[var(--bk-card-gap)]">
          {shown.map((m, i) => {
            const line = lineOf(m);
            return (
              <li key={m.id} data-testid="recipe-row" className="border-b border-line wide:border-b-0">
                <Link
                  href={`/favorites/recipe?meal=${m.id}`}
                  className="flex items-center gap-x-[var(--bk-photo-gap)] py-2.5 text-ink no-underline bk-press wide:block wide:py-0"
                >
                  <Photo
                    src={photos[m.id] ?? null}
                    name={m.name}
                    crop="tile"
                    preview={m.photo_preview}
                    width={m.photo_width}
                    priority={i < 4}
                    hint={false}
                    className="w-[min(6.5rem,29vw)] shrink-0 aspect-[4/3]! rounded-md wide:w-full wide:aspect-[178/108]!"
                  />
                  <span className="flex min-w-0 flex-1 items-center gap-2 wide:mt-2 wide:items-start">
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-display text-dish-row">{m.name}</span>
                      {m.recipe_from && <span className="block break-words text-meta text-ink-soft">From {m.recipe_from}</span>}
                      <MadeLine minutes={m.total_minutes} strong={line.strong} rest={line.rest} />
                      <FlagLines flags={flagsById.get(m.id) ?? []} people={people} />
                    </span>
                    {m.is_favorite && (
                      <span className="shrink-0 text-accent [&_svg]:fill-current">
                        <Icon icon={Bookmark} size={20} />
                        <span className="sr-only">Favorite</span>
                      </span>
                    )}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {sheet}
    </section>
  );
}

/** The ways a recipe gets into Basket, from wherever it is now. */
function AddRecipeSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet label="Add a recipe" title="Add a recipe" onClose={onClose}>
      <nav aria-label="Ways to add a recipe" className="flex flex-col divide-y divide-line px-4 pb-4">
        {WAYS.map((w) => (
          <Link key={w.name} href={w.href} className="flex min-h-15 items-center gap-3 py-2 text-ink no-underline bk-press">
            <Icon icon={w.icon} size={22} />
            <span className="min-w-0 flex-1">
              <span className="block text-body font-semibold">{w.name}</span>
              <span className="block text-meta text-ink-soft">{w.about}</span>
            </span>
            <Icon icon={ChevronRight} size={18} />
          </Link>
        ))}
      </nav>
    </Sheet>
  );
}

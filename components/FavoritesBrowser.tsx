"use client";

import Link from "next/link";
import { isFamilyRecipe } from "@/lib/cards/card";
import { roundButton, roundButtonSolid, tabWord } from "@/lib/ui";
import { useEffect, useMemo, useState } from "react";
import { Check, Plus, Search } from "lucide-react";
import { hopToWeek } from "@/lib/motion/favorite-hop";
import { AllergyWarning } from "@/components/flags/AllergyWarning";
import { cardFlagText, FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { fillFacts, mealsNeedingFacts } from "@/lib/list/facts-client";
import { fillPrep } from "@/lib/list/prep-client";
import { photoVerdict } from "@/lib/photos/verdict";
import { ensurePreviews } from "@/lib/photos/ensure-previews";
import { ButtonLink, IconButton } from "@/components/ui/Button";
import { Photo } from "@/components/ui/Photo";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { TextField } from "@/components/ui/Field";
import { EmptyState, ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { createBrowserClient } from "@/lib/db/client";
import { listPeople } from "@/lib/db/queries/household";
import { listItemStores, listPrices } from "@/lib/db/queries/list";
import { filterFavorites, listFavorites, mealPhotoSrcs, toMeal, type FavoriteFilter } from "@/lib/db/queries/meals";
import { listDinnerDates, listVerdicts } from "@/lib/db/queries/verdicts";
import type { Household, MealRow } from "@/lib/db/rows";
import type { Store } from "@/lib/domain/list";
import { scaleMeal } from "@/lib/domain/scaling";
import { lastHad, latestAnswer, mealLine, orderFavorites, type Dinner, type Verdict } from "@/lib/domain/verdicts";
import { todayIn } from "@/lib/domain/weeks";
import type { Person } from "@/lib/domain/types";
import { favoritesCosts, storeFor, toPriceMap, type PriceRow } from "@/lib/list/prices";
import { useStoreSetup } from "@/components/StoreSetup";
import { singleFlight } from "@/lib/list/single-flight";
import { subscribeHousehold } from "@/lib/realtime";
import type { Flag } from "@/lib/domain/flags";
import { formatMinutes } from "@/lib/week/format";
import { mealTag } from "@/lib/week/note";

type Chip = "all" | "family" | FavoriteFilter;

const TAGS = { vegetarian: "Vegetarian", swap: "Veg swap" } as const;

interface Pricing {
  itemStores: Map<string, Store>;
  prices: PriceRow[];
}

interface History {
  verdicts: Verdict[];
  dinners: Dinner[];
}

/** "Everyone liked it · last had Nov 22": quiet words, with the date kept on one line. */
export function MadeLine({ strong, rest, minutes = null }: { strong: string; rest: string | null; minutes?: number | null }) {
  return (
    // Never clamped: "3 of 4 liked it · 1 didn’t try · last had Nov 3" can wrap past two lines on a narrow tile, and the
    // date must stay in view.
    <span data-testid="favorite-made" className="block text-meta text-ink-soft">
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

/** The household's saved meals: search, filter chips and a "+" on every row. The most made one leads the page with its photo. */
export function FavoritesBrowser({
  household,
  addLabel,
  anywayLabel = "Add to this week anyway",
  onAdd,
  emptyAction,
  title,
}: {
  household: Household;
  addLabel: (meal: MealRow) => string;
  /** The text of the second button when a recipe lists an allergy. */
  anywayLabel?: string;
  /** Resolves to true once the dinner is on the week, on a screen that stays: its photo then hops to the Week tab. */
  onAdd: (meal: MealRow) => void | Promise<void | boolean>;
  /** A way on from the empty list (Favorites passes "Find a dinner"; the Add a meal tab does not). */
  emptyAction?: { label: string; href: string };
  /** The screen's name: a heading over the list, or for a screen reader only once a photo leads the page. */
  title: string;
}) {
  const sb = useMemo(() => createBrowserClient(), []);
  const [rows, setRows] = useState<MealRow[] | null>(null);
  const [photos, setPhotos] = useState<Record<string, string | null>>({});
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [q, setQ] = useState("");
  const [chip, setChip] = useState<Chip>("all");
  const [people, setPeople] = useState<Person[]>([]);
  const [pricing, setPricing] = useState<Pricing | null>(null);
  const [warning, setWarning] = useState<{ meal: MealRow; flags: Flag[] } | null>(null);
  // The dinner that was just added wears a check for a moment.
  const [justAdded, setJustAdded] = useState<string | null>(null);
  useEffect(() => {
    if (!justAdded) return;
    const t = setTimeout(() => setJustAdded(null), 1800);
    return () => clearTimeout(t);
  }, [justAdded]);
  // How dinners went. Read apart from the list: if it fails, rows keep "Made N times" in the saved order.
  const [history, setHistory] = useState<History | null>(null);
  // The household's first slot is its dinner, as on the week's card.
  const slot = household.slots?.[0] ?? "dinner";

  useEffect(() => {
    let alive = true;
    Promise.all([listVerdicts(sb, household.id), listDinnerDates(sb, household.id, { slot })])
      .then(([verdicts, dinners]) => {
        if (alive) setHistory({ verdicts, dinners });
      })
      .catch(() => {
        // The rows simply say what they said before.
      });
    return () => {
      alive = false;
    };
  }, [sb, household.id, slot, attempt]);

  // One load at a time (as on the week): changes that arrive while one is out make one more load, not one each.
  const [flight] = useState(() => singleFlight());

  useEffect(() => {
    let run = 0;
    async function loadOnce() {
      const mine = ++run;
      let shown: MealRow[] | null = null;
      try {
        // People come with the rows, so a row is never drawn without its flags.
        const [all, loadedPeople] = await Promise.all([listFavorites(sb, household.id), listPeople(sb, household.id)]);
        const urls = await mealPhotoSrcs(sb, all);
        if (mine !== run) return;
        setRows(all);
        setPeople(loadedPeople);
        setPhotos(urls);
        setTimeout(() => ensurePreviews(all), 0); // never throws, never awaited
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

  const narrowedRows = useMemo(() => {
    if (!rows) return [];
    const pool = chip === "family" ? rows.filter(isFamilyRecipe) : rows;
    const narrowed = filterFavorites(pool, { q, filter: chip === "all" || chip === "family" ? undefined : chip, costs });
    // Liked first and retired last, only on the plain list: a search or another chip keeps its own order.
    return history && chip === "all" && !q.trim() ? orderFavorites(narrowed, history.verdicts) : narrowed;
  }, [rows, q, chip, costs, history]);
  // The dinner made most often leads the page, when it has a photo big enough to.
  const [tooSmall, setTooSmall] = useState<ReadonlySet<string>>(new Set());
  const lead = useMemo(() => {
    const top = (rows ?? []).reduce<MealRow | null>((best, m) => (m.times_planned > (best?.times_planned ?? 0) ? m : best), null);
    return top && photos[top.id] && !tooSmall.has(top.id) && photoVerdict("hero", top.photo_width) === "ok" ? top : null;
  }, [rows, photos, tooSmall]);
  const shown = lead && chip === "all" && !q.trim() ? narrowedRows.filter((m) => m.id !== lead.id) : narrowedRows;

  const today = useMemo(() => todayIn(household.time_zone), [household.time_zone]);

  const flagsById = useMemo(
    () => new Map<string, Flag[]>((rows ?? []).map((r) => [r.id, flagsOf(toMeal(r), people)])),
    [rows, people],
  );

  if (error && !rows) {
    return (
      <>
      <ScreenHeader title={title} />
      <div className="bk-gutter mt-3">
        <ErrorBanner
          message="Couldn’t load your favorites."
          actionLabel="Try again"
          onAction={() => {
            setError(false);
            setAttempt((n) => n + 1);
          }}
        />
      </div>
      </>
    );
  }
  if (!rows) {
    return (
      <>
        <ScreenHeader title={title} />
        <div className="bk-gutter mt-3 flex flex-col gap-6">
          <Loading label="Loading favorites…" />
          {[0, 1, 2, 3].map((i) => (
            <SkeletonLines key={i} lines={2} size="body" />
          ))}
        </div>
      </>
    );
  }

  const family = rows.filter(isFamilyRecipe).length;
  const chips: { id: Chip; label: string }[] = [
    { id: "all", label: `All ${rows.length}` },
    { id: "family", label: family > 0 ? `Family recipes ${family}` : "Family recipes" },
    { id: "vegetarian", label: "Vegetarian" },
    { id: "under15", label: "Under $15" },
    { id: "most", label: "Most made" },
  ];

  const lineOf = (m: MealRow) =>
    mealLine({
      verdict: history ? latestAnswer(history.verdicts, m.id) : null,
      lastHad: history ? lastHad(history.dinners, m.id, today) : null,
      timesPlanned: m.times_planned,
    });
  const add = (m: MealRow) => {
    const flags = flagsById.get(m.id) ?? [];
    if (flags.some((f) => f.kind === "allergy")) setWarning({ meal: m, flags });
    else put(m);
  };
  const put = (m: MealRow) =>
    void Promise.resolve(onAdd(m)).then((ok) => {
      if (ok !== true) return;
      setJustAdded(m.id);
      hopToWeek(m.id);
    });
  const addButton = (m: MealRow, solid: boolean) => (
    <IconButton
      icon={justAdded === m.id ? Check : Plus}
      data-add={m.id}
      size={solid ? 24 : 22}
      label={`${addLabel(m)}${cardFlagText(toMeal(m), people)}`}
      onClick={() => add(m)}
      className={solid ? roundButtonSolid : roundButton}
    />
  );

  return (
    <div data-split={lead ? "" : undefined}>
      {lead ? (
        <>
          <h1 className="sr-only">{title}</h1>
          <div className="relative h-[33.4svh] min-h-52 w-full overflow-hidden wide:fixed wide:inset-y-0 wide:left-0 wide:h-auto wide:w-[47vw]">
            <Photo
              src={photos[lead.id] ?? null}
              name={lead.name}
              crop="hero"
              preview={lead.photo_preview}
              width={lead.photo_width}
              priority
              hint={false}
              onDemote={() => setTooSmall((prev) => new Set(prev).add(lead.id))}
              onFallback={() => setTooSmall((prev) => new Set(prev).add(lead.id))}
              className="absolute! inset-0 aspect-auto!"
            />
          </div>
          <div data-testid="favorite-lead" className="bk-gutter flex items-center gap-3 pt-4">
            <div className="min-w-0 flex-1">
              <p className="text-small text-ink-soft">Your most made dinner</p>
              <h2 className="break-words font-display text-lead text-ink">{lead.name}</h2>
              <FlagLines flags={flagsById.get(lead.id) ?? []} people={people} />
            </div>
            {addButton(lead, true)}
          </div>
        </>
      ) : (
        <ScreenHeader title={title} />
      )}

      <div className="bk-gutter mt-3 bk-scroll-x" data-scroll-x>
        <div role="group" aria-label="Filter" className="flex w-max min-w-full gap-[var(--bk-tab-gap)] pb-px bk-underline">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={chip === c.id}
              onClick={() => setChip(c.id)}
              className={`${tabWord} ${
                chip === c.id ? "border-b-accent text-ink" : "border-b-transparent text-ink-soft"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="bk-gutter mt-3">
        <TextField
          label="Search favorites"
          hideLabel
          icon={Search}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search meals or ingredients"
        />
      </div>

      {chip === "under15" && priced && priced.notPriced > 0 && (
        <p data-testid="not-priced-yet" className="bk-gutter mt-3 text-small text-ink-soft">
          {priced.notPriced} not priced yet
        </p>
      )}

      {shown.length === 0 ? (
        <div className="bk-gutter">
          {rows.length === 0 ? (
            <>
              <EmptyState sentence="Nothing saved yet. Meals you keep will wait here." />
              {emptyAction && (
                <div className="-mt-4 pb-8">
                  <ButtonLink variant="ghost" href={emptyAction.href}>
                    {emptyAction.label}
                  </ButtonLink>
                </div>
              )}
            </>
          ) : (
            (narrowedRows.length === 0 || !lead) && (
              <p className="py-8 text-body text-ink">
                {chip === "family" && family === 0
                  ? "No family recipes yet. Photograph a handwritten card or a cookbook page, and it’s kept here with its photo."
                  : "No favorites match that."}
              </p>
            )
          )}
        </div>
      ) : (
        <ul className="bk-gutter mt-1">
          {shown.map((m) => {
            const tag = mealTag(toMeal(m), m.source_url);
            const line = lineOf(m);
            return (
              <li key={m.id} data-testid="favorite-row" className="flex items-center gap-[var(--bk-photo-gap)] border-b border-line py-2.5">
                <Photo
                  src={photos[m.id] ?? null}
                  name={m.name}
                  crop="thumb"
                  preview={m.photo_preview}
                  width={m.photo_width}
                  className="w-26 shrink-0 aspect-[4/3]! rounded-md"
                />
                <span className="min-w-0 flex-1">
                  {isFamilyRecipe(m) ? (
                    // A family recipe opens on its own page, card and all.
                    <Link href={`/favorites/recipe?meal=${m.id}`} className="flex min-h-11 items-center break-words font-display text-dish-row text-ink no-underline">
                      {m.name}
                    </Link>
                  ) : (
                    <span className="block break-words font-display text-dish-row text-ink">{m.name}</span>
                  )}
                  {m.recipe_from && <span className="block break-words text-meta text-ink-soft">From {m.recipe_from}</span>}
                  <MadeLine strong={line.strong} rest={line.rest} />
                  {tag && <span className="block text-meta text-ink-soft">{TAGS[tag]}</span>}
                  <FlagLines flags={flagsById.get(m.id) ?? []} people={people} />
                </span>
                {addButton(m, false)}
              </li>
            );
          })}
        </ul>
      )}
      {warning && (
        <AllergyWarning
          name={warning.meal.name}
          flags={warning.flags}
          people={people}
          anywayLabel={anywayLabel}
          onPick={() => setWarning(null)}
          onAnyway={() => {
            const meal = warning.meal;
            setWarning(null);
            put(meal);
          }}
        />
      )}
    </div>
  );
}

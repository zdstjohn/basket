"use client";

import { cardColumns } from "@/lib/ui";
import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { HiddenLine } from "@/components/busy/HiddenLine";
import { MadeLine } from "@/components/RecipesScreen";
import { AllergyWarning } from "@/components/flags/AllergyWarning";
import { cardFlagText, FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { Photo } from "@/components/ui/Photo";
import { ErrorBanner, Loading, SkeletonTile } from "@/components/ui/states";
import { createBrowserClient } from "@/lib/db/client";
import { filterFavorites, listRecipes, mealPhotoSrcs, toMeal } from "@/lib/db/queries/meals";
import { listDinnerDates, listVerdicts } from "@/lib/db/queries/verdicts";
import type { Household, MealRow } from "@/lib/db/rows";
import type { Flag } from "@/lib/domain/flags";
import type { Person } from "@/lib/domain/types";
import { lastHad, latestAnswer, mealLine, orderFavorites, type Dinner, type Verdict } from "@/lib/domain/verdicts";
import { todayIn } from "@/lib/domain/weeks";
import { noneLine } from "@/lib/use-up/words";
import { formatMinutes } from "@/lib/week/format";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import type { Sale } from "@/lib/domain/sales";
import { headlineSales, saleDinners, type Skip } from "@/lib/sales/dinners";
import { onSaleLine } from "@/lib/sales/words";
import { mealLines, usesFoods } from "@/lib/use-up/match";
import { quietLink } from "@/lib/ui";
import { hiddenLine, mealQuick, quickSplit } from "@/lib/recipes/search/quick";

/** How long the dinners wait for how they went, which puts them in order. */
const HISTORY_MS = 1500;
/** The dinners shown before "Show all", so the ones on sale are not pushed off the page. */
const FIRST = 6;
const ON_SALE = 4;

/**
 * The family's own dinners, under the search box until something is searched: tap one and it is on that night. Words in
 * the box narrow them, so a saved dinner is found before the web is asked. An allergy asks first, as everywhere.
 */
export function FamilyLiked({
  household,
  people,
  query,
  addLabel,
  anywayLabel,
  onAdd,
  quickOnly,
  onShowAll,
  using,
  onSearchUsing,
  sale,
}: {
  household: Household;
  /** Null until the family has loaded: nothing can be added before the allergy check can run. */
  people: Person[] | null;
  query: string;
  addLabel: (meal: MealRow) => string;
  anywayLabel: string;
  onAdd: (meal: MealRow) => void | Promise<void>;
  quickOnly: boolean;
  onShowAll: () => void;
  /** Foods picked to be used: only dinners that use one of them show. */
  using: string[];
  /** Looks past the family's own for a recipe with those foods. */
  onSearchUsing: () => void;
  /** What is on sale and where; null while a side is being picked, or with nothing current. */
  sale: { store: string; sales: Sale[]; skip: Skip } | null;
}): ReactElement | null {
  const sb = useMemo(() => createBrowserClient(), []);
  const [rows, setRows] = useState<MealRow[] | null>(null);
  const [photos, setPhotos] = useState<Record<string, string | null>>({});
  const [history, setHistory] = useState<{ verdicts: Verdict[]; dinners: Dinner[] } | null | undefined>(undefined); // undefined: still on its way
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [warning, setWarning] = useState<{ meal: MealRow; flags: Flag[] } | null>(null);
  const [adding, setAdding] = useState(false);
  const slot = household.slots?.[0] ?? "dinner";

  useEffect(() => {
    let alive = true;
    (async () => {
      const all = await listRecipes(sb, household.id);
      const urls = await mealPhotoSrcs(sb, all);
      if (!alive) return;
      setPhotos(urls);
      setRows(all);
    })().catch(() => {
      if (alive) setFailed(true);
    });
    // Its own read: without it the dinners just say how often they were made, in the saved order.
    Promise.all([listVerdicts(sb, household.id), listDinnerDates(sb, household.id, { slot })])
      .then(([verdicts, dinners]) => {
        if (alive) setHistory({ verdicts, dinners });
      })
      .catch(() => {
        if (alive) setHistory((h) => h ?? null);
      });
    // It orders the dinners, so they wait for it, but not long.
    const enough = setTimeout(() => setHistory((h) => h ?? null), HISTORY_MS);
    return () => {
      alive = false;
      clearTimeout(enough);
    };
  }, [sb, household.id, slot, attempt]);

  const today = todayIn(household.time_zone);
  const q = query.trim();
  const found = useMemo(() => {
    const some = filterFavorites(rows ?? [], { q });
    return history && !q ? orderFavorites(some, history.verdicts) : some;
  }, [rows, q, history]);
  const uses = useMemo(() => {
    const m = new Map<string, string[]>();
    if (using.length > 0) for (const r of rows ?? []) m.set(r.id, usesFoods(mealLines(toMeal(r)), using));
    return m;
  }, [rows, using]);
  // The dinners that use the most of what was picked come first.
  const wanted = using.length === 0 ? found
    : found.filter((r) => (uses.get(r.id) ?? []).length > 0).sort((a, b) => (uses.get(b.id) ?? []).length - (uses.get(a.id) ?? []).length);
  const { shown, hidden } = quickSplit(wanted, mealQuick, quickOnly);
  const [all, setAll] = useState(false);
  const listed = all || q || using.length > 0 ? shown : shown.slice(0, FIRST);
  const onSale = useMemo(
    () => (sale && rows && people && !q && using.length === 0
      ? quickSplit(saleDinners(rows, people, headlineSales(sale.sales), sale.skip, history?.verdicts ?? [], true), (d) => mealQuick(d.row), quickOnly).shown.slice(0, ON_SALE)
      : []),
    [sale, rows, people, q, using, history, quickOnly],
  );
  const hiddenWords = hiddenLine("favorites", shown.length, hidden);

  async function add(meal: MealRow) {
    if (adding) return;
    setAdding(true);
    try {
      await onAdd(meal);
    } finally {
      setAdding(false);
    }
  }

  if (failed) {
    return (
      <div className="bk-gutter mt-3">
        <ErrorBanner
          message="Couldn’t load your recipes."
          actionLabel="Try again"
          onAction={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        />
      </div>
    );
  }
  const grid = `${cardColumns} mt-2 items-start gap-x-[var(--bk-photo-gap)] gap-y-[var(--bk-card-gap)] md:grid-cols-3 wide:grid-cols-4`;
  if (!rows || people === null || history === undefined) {
    return (
      <div className="bk-gutter mt-4">
        <Loading label="Loading your recipes…" />
        <div className={grid}>
          {[0, 1, 2, 3].map((i) => (
            <SkeletonTile key={i} crop="tile" />
          ))}
        </div>
      </div>
    );
  }
  if (rows.length === 0) {
    return (
      <p className="bk-gutter mt-4 text-body text-ink-soft">Search for a dish or an ingredient. The dinners you save will show up here next time.</p>
    );
  }
  const tile = (m: MealRow, extra: ReactNode) => {
    const meal = toMeal(m);
    const flags = flagsOf(meal, people);
    const line = mealLine({
      verdict: history ? latestAnswer(history.verdicts, m.id) : null,
      lastHad: history ? lastHad(history.dinners, m.id, today) : null,
      timesPlanned: m.times_planned,
    });
    return (
      <button
        type="button"
        aria-label={`${addLabel(m)}${cardFlagText(meal, people)}`}
        disabled={adding}
        onClick={() => (flags.some((f) => f.kind === "allergy") ? setWarning({ meal: m, flags }) : void add(m))}
        className="block w-full text-left text-ink bk-press"
      >
        <Photo src={photos[m.id] ?? null} name={m.name} crop="tile" preview={m.photo_preview} width={m.photo_width} hint={false} className="rounded-md aspect-[178/118]!" />
        <span className="mt-2 mb-1 block break-words font-display text-dish-card">{m.name}</span>
        {extra ?? <MadeLine minutes={m.total_minutes} strong={line.strong} rest={line.rest} />}
        <FlagLines flags={flags} people={people} />
      </button>
    );
  };
  if (shown.length === 0 && !hiddenWords && using.length === 0) return null;

  return (
    <>
    <section aria-label="From your recipes" className="bk-gutter mt-4">
      <h2 className="font-display text-title text-ink">From your recipes</h2>
      {hiddenWords && <HiddenLine words={hiddenWords} onShowAll={onShowAll} />}
      {using.length > 0 && wanted.length === 0 && <p className="mt-1 text-body text-ink">{noneLine(using)}</p>}
      <ul className={grid}>
        {listed.map((m) => {
          const used = uses.get(m.id) ?? [];
          return (
            <li key={m.id} data-testid="liked-dinner">
              {tile(
                m,
                used.length > 0 ? (
                  <span data-testid="liked-uses" className="block break-words text-label text-ink-soft">
                    {[m.total_minutes ? formatMinutes(m.total_minutes) : null, `uses ${used.join(", ")}`].filter(Boolean).join(", ")}
                  </span>
                ) : null,
              )}
            </li>
          );
        })}
      </ul>
      {listed.length < shown.length && (
        <button type="button" className={`${quietLink} mt-2 text-accent!`} onClick={() => setAll(true)}>
          Show all {shown.length}
        </button>
      )}
      {using.length > 0 && (
        <Button variant="ghost" className="mt-4 w-full" onClick={onSearchUsing}>
          <Icon icon={Search} size={18} />
          Search recipes with {using.length === 1 ? using[0] : "these"}
        </Button>
      )}
    </section>
    {sale && onSale.length > 0 && (
      <section aria-label={`On sale at ${sale.store}`} className="bk-gutter mt-6">
        <h2 className="font-display text-title text-ink">On sale at {sale.store}</h2>
        <ul className={grid}>
          {onSale.map(({ row, saving }) => {
            const words = onSaleLine(saving.foods);
            return (
              <li key={row.id} data-testid="sale-dinner">
                {tile(row, words && <span className="block break-words text-label text-sale">{words.strong} {words.rest}</span>)}
              </li>
            );
          })}
        </ul>
      </section>
    )}
      {warning && (
        <AllergyWarning
          name={warning.meal.name}
          flags={warning.flags}
          people={people}
          anywayLabel={anywayLabel}
          onPick={() => setWarning(null)}
          onAnyway={() => {
            const { meal } = warning;
            setWarning(null);
            void add(meal);
          }}
        />
      )}
    </>
  );
}

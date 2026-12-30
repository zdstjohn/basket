"use client";

import { cardColumns } from "@/lib/ui";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { HiddenLine } from "@/components/busy/HiddenLine";
import { MadeLine } from "@/components/FavoritesBrowser";
import { AllergyWarning } from "@/components/flags/AllergyWarning";
import { cardFlagText, FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { Photo } from "@/components/ui/Photo";
import { ErrorBanner, Loading, SkeletonTile } from "@/components/ui/states";
import { createBrowserClient } from "@/lib/db/client";
import { filterFavorites, listFavorites, mealPhotoSrcs, toMeal } from "@/lib/db/queries/meals";
import { listDinnerDates, listVerdicts } from "@/lib/db/queries/verdicts";
import type { Household, MealRow } from "@/lib/db/rows";
import type { Flag } from "@/lib/domain/flags";
import type { Person } from "@/lib/domain/types";
import { lastHad, latestAnswer, mealLine, orderFavorites, type Dinner, type Verdict } from "@/lib/domain/verdicts";
import { todayIn } from "@/lib/domain/weeks";
import { hiddenLine, mealQuick, quickSplit } from "@/lib/recipes/search/quick";

/** How long the dinners wait for how they went, which puts them in order. */
const HISTORY_MS = 1500;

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
      const all = await listFavorites(sb, household.id);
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
  const { shown, hidden } = quickSplit(found, mealQuick, quickOnly);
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
          message="Couldn’t load your favorites."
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
        <Loading label="Loading favorites…" />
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
  if (shown.length === 0 && !hiddenWords) return null;

  return (
    <section aria-label="Your family liked" className="bk-gutter mt-4">
      <h2 className="font-display text-title text-ink">{q ? "From your favorites" : "Your family liked"}</h2>
      {hiddenWords && <HiddenLine words={hiddenWords} onShowAll={onShowAll} />}
      <ul className={grid}>
        {shown.map((m) => {
          const meal = toMeal(m);
          const flags = flagsOf(meal, people);
          const line = mealLine({
            verdict: history ? latestAnswer(history.verdicts, m.id) : null,
            lastHad: history ? lastHad(history.dinners, m.id, today) : null,
            timesPlanned: m.times_planned,
          });
          return (
            <li key={m.id} data-testid="liked-dinner">
              <button
                type="button"
                aria-label={`${addLabel(m)}${cardFlagText(meal, people)}`}
                disabled={adding}
                onClick={() => (flags.some((f) => f.kind === "allergy") ? setWarning({ meal: m, flags }) : void add(m))}
                className="block w-full text-left text-ink bk-press"
              >
                <Photo src={photos[m.id] ?? null} name={m.name} crop="tile" preview={m.photo_preview} width={m.photo_width} hint={false} className="rounded-md aspect-[178/118]!" />
                <span className="mt-2 mb-1 block break-words font-display text-dish-card">{m.name}</span>
                <MadeLine minutes={m.total_minutes} strong={line.strong} rest={line.rest} />
                <FlagLines flags={flags} people={people} />
              </button>
            </li>
          );
        })}
      </ul>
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
    </section>
  );
}

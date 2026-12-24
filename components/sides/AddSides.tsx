"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactElement } from "react";
import { Check, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AllergyWarning } from "@/components/flags/AllergyWarning";
import { cardFlagText, FlagLines, flagsOf } from "@/components/flags/FlagLines";
import { Button, IconButton } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { ErrorBanner, SkeletonLines } from "@/components/ui/states";
import { ovenHeat } from "@/lib/cook/together";
import { filterFavorites, listFavorites, mealPhotoSrcs, toFacts, toMeal } from "@/lib/db/queries/meals";
import { addSides, NightGoneError, quickSideMeal } from "@/lib/db/queries/sides";
import type { MealRow } from "@/lib/db/rows";
import type { Database } from "@/lib/db/types";
import type { Flag } from "@/lib/domain/flags";
import { MAX_SIDES, QUICK_SIDES, type QuickSide } from "@/lib/domain/sides";
import type { Meal, Person } from "@/lib/domain/types";
import { barBottom, quietLink, roundButton, searchInput } from "@/lib/ui";
import { formatMinutes } from "@/lib/week/format";

/** Favorites shown before anything is typed. */
const FIRST_FAVORITES = 8;

interface Choice {
  /** "quick:garlic-bread", or the meal's id. */
  id: string;
  name: string;
  detail: string;
  meal: Meal;
  photo: { src: string | null; preview: string | null; width: number | null };
}

function quickMeal(s: QuickSide): Meal {
  return { id: `quick:${s.key}`, name: s.name, baseServings: s.servings, ingredients: s.ingredients, vegSwap: null, everyoneVegetarian: false, isFavorite: false };
}

const timesMade = (n: number): string | null => (n === 0 ? null : n === 1 ? "made once" : n === 2 ? "made twice" : `made ${n} times`);

/** "What goes with it?": quick sides, the family's own favorites, and a way on to the recipe search. */
export function AddSides({
  sb,
  householdId,
  nightId,
  dinner,
  people,
  beside,
  searchHref,
  onBack,
  onAdded,
  onGone,
}: {
  sb: SupabaseClient<Database>;
  householdId: string;
  nightId: string;
  dinner: MealRow;
  people: Person[];
  /** The meals already beside this dinner. */
  beside: MealRow[];
  /** Where a typed search goes on: Add a dinner, adding a side. */
  searchHref: (query: string) => string;
  onBack: () => void;
  /** The sides are saved; the week reads itself again. */
  onAdded: () => Promise<void>;
  onGone: (message: string) => void;
}): ReactElement {
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState<{ rows: MealRow[]; photos: Record<string, string | null> } | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [warning, setWarning] = useState<{ choice: Choice; flags: Flag[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const rows = await listFavorites(sb, householdId);
      const photos = await mealPhotoSrcs(sb, rows);
      if (alive) setFavorites({ rows, photos });
    })().catch(() => {
      if (alive) setFailed(true);
    });
    return () => {
      alive = false;
    };
  }, [sb, householdId, attempt]);

  const room = MAX_SIDES - beside.length;
  const q = query.trim();
  const heat = useMemo(() => {
    const f = toFacts(dinner);
    return ovenHeat({ id: dinner.id, name: dinner.name, steps: f.steps, totalMinutes: f.totalMinutes });
  }, [dinner]);

  const quick = useMemo(
    () =>
      QUICK_SIDES.filter((s) => !beside.some((b) => b.side_key === s.key) && s.name.toLowerCase().includes(q.toLowerCase())).map((s): Choice => {
        const own = ovenHeat({ id: s.key, name: s.name, steps: s.steps, totalMinutes: s.minutes });
        const note = s.note ?? (heat !== null && own !== null && Math.abs(heat - own) <= 25 ? "same oven heat" : null);
        return {
          id: `quick:${s.key}`,
          name: s.name,
          detail: [formatMinutes(s.minutes), note].filter(Boolean).join(", "),
          meal: quickMeal(s),
          photo: { src: null, preview: null, width: null },
        };
      }),
    [beside, heat, q],
  );
  const saved = useMemo(() => {
    const rows = filterFavorites(favorites?.rows ?? [], { q }).filter((r) => r.id !== dinner.id && !beside.some((b) => b.id === r.id));
    // What was saved as a side leads; the rest keep their order, newest first.
    const ordered = [...rows.filter((r) => r.is_side), ...rows.filter((r) => !r.is_side)];
    return (q ? ordered : ordered.slice(0, FIRST_FAVORITES)).map((r): Choice => ({
      id: r.id,
      name: r.name,
      detail: [r.total_minutes === null ? null : formatMinutes(r.total_minutes), timesMade(r.times_planned)].filter(Boolean).join(", "),
      meal: toMeal(r),
      photo: { src: favorites?.photos[r.id] ?? null, preview: r.photo_preview, width: r.photo_width },
    }));
  }, [favorites, q, dinner.id, beside]);

  const toggle = (c: Choice, flags: Flag[]) => {
    setError(null);
    if (picked.includes(c.id)) setPicked(picked.filter((x) => x !== c.id));
    else if (flags.some((f) => f.kind === "allergy")) setWarning({ choice: c, flags });
    else setPicked([...picked, c.id]);
  };

  async function add() {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const ids: string[] = [];
      for (const id of picked) {
        const s = QUICK_SIDES.find((x) => `quick:${x.key}` === id);
        ids.push(s ? await quickSideMeal(sb, householdId, s) : id);
      }
      await addSides(sb, householdId, nightId, ids);
    } catch (e) {
      if (e instanceof NightGoneError) {
        onGone(e.message);
        return;
      }
      setError("We couldn’t add that. Try again.");
      setSaving(false);
      return;
    }
    // Saved. A reload that fails shows its own error on the week.
    await onAdded().catch(() => {});
  }

  const list = (title: string, choices: Choice[]) =>
    choices.length > 0 && (
      <section aria-label={title}>
        <h3 className="font-display text-title text-ink">{title}</h3>
        <ul className="divide-y divide-line border-b border-line">
          {choices.map((c) => {
            const on = picked.includes(c.id);
            const flags = flagsOf(c.meal, people);
            return (
              <li key={c.id} data-testid="side-choice">
                <button
                  type="button"
                  aria-pressed={on}
                  aria-label={`${c.name}${c.detail ? `, ${c.detail}` : ""}${cardFlagText(c.meal, people)}`}
                  disabled={saving || (!on && picked.length >= room)}
                  onClick={() => toggle(c, flags)}
                  className="flex w-full items-center gap-3 py-2 text-left text-ink bk-press disabled:opacity-45"
                >
                  <Photo src={c.photo.src} name={c.name} crop="thumb" preview={c.photo.preview} width={c.photo.width} className="w-[76px] shrink-0 aspect-[4/3]! rounded-sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-display text-dish">{c.name}</span>
                    {c.detail && <span className="block text-small text-ink-soft">{c.detail}</span>}
                    <FlagLines flags={flags} people={people} />
                  </span>
                  <span aria-hidden="true" className={`${roundButton} grid min-h-11 min-w-11 place-items-center ${on ? "bg-accent text-on-accent ring-accent!" : ""}`}>
                    <Icon icon={on ? Check : Plus} size={20} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );

  return (
    <div data-testid="add-sides" className="flex min-h-full flex-col">
      <div className="flex flex-1 flex-col gap-4 px-4 pt-[calc(var(--bk-safe-top)+8px)] pb-6 md:pt-4">
        <div>
          <IconButton icon={ChevronLeft} size={26} label="Back to the dinner" onClick={onBack} className="-ml-2.5" />
          <h2 className="break-words text-balance font-display text-question text-ink">What goes with it?</h2>
          <p className="mt-0.5 break-words text-small text-ink-soft">{dinner.name}</p>
        </div>
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Find a side"
          placeholder="A side or an ingredient"
          className={searchInput}
        />
        {q && (
          <Link href={searchHref(q)} className={`${quietLink} justify-between text-accent!`}>
            Search recipes for “{q}”
            <Icon icon={ChevronRight} size={18} />
          </Link>
        )}
        {list("Quick to add", quick)}
        {failed ? (
          <ErrorBanner
            message="Couldn’t load your favorites."
            actionLabel="Try again"
            onAction={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          />
        ) : favorites === null ? (
          <SkeletonLines lines={3} size="body" />
        ) : (
          list("From your favorites", saved)
        )}
      </div>
      <div className={`${barBottom} flex flex-col gap-2`}>
        {error && <ErrorBanner message={error} />}
        <p className="text-small text-ink">
          {picked.length >= room ? `That’s ${MAX_SIDES} sides, the most a dinner can have.` : "What they need goes on your shopping list."}
        </p>
        <Button variant="main" disabled={picked.length === 0} busy={saving} busyLabel="Adding…" onClick={() => void add()}>
          {picked.length === 0 ? "Pick a side" : picked.length === 1 ? "Add 1 side" : `Add ${picked.length} sides`}
        </Button>
      </div>
      {warning && (
        <AllergyWarning
          name={warning.choice.name}
          flags={warning.flags}
          people={people}
          anywayLabel="Add it anyway"
          pickLabel="Pick a different side"
          onPick={() => setWarning(null)}
          onAnyway={() => {
            setPicked([...picked, warning.choice.id]);
            setWarning(null);
          }}
        />
      )}
    </div>
  );
}

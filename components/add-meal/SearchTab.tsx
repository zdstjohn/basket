"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Clock, Info, Search } from "lucide-react";
import { Sheet, useSheetClose } from "@/components/Sheet";
import { Banner } from "@/components/ui/Banner";
import { TextField } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { RadioRows } from "@/components/ui/RadioRows";
import { EmptyState, ErrorBanner, Loading, SkeletonLines, SkeletonTile } from "@/components/ui/states";
import { cardFlagText, cardLines, FlagLines, flagsOf } from "@/components/flags/FlagLines";
import type { Flag } from "@/lib/domain/flags";
import type { Person } from "@/lib/domain/types";
import type { RecipeOption, RecipeSource } from "@/lib/recipes/search/provider";
import { isMostLoved, ratingLine } from "@/lib/recipes/search/loved";
import { linesOf, sharesLine, sortByOverlap } from "@/lib/recipes/search/overlap";
import type { Sale } from "@/lib/domain/sales";
import { saleFoodsIn } from "@/lib/sales/dinners";
import { onSaleLine } from "@/lib/sales/words";
import { hiddenLine, optionQuick, quickSplit } from "@/lib/recipes/search/quick";
import { usesFoods } from "@/lib/use-up/match";
import { usesUpLine } from "@/lib/use-up/words";
import { HiddenLine } from "@/components/busy/HiddenLine";
import { QUICK_LABEL } from "@/lib/domain/busy";
import { ghostButton, quietLink } from "@/lib/ui";
import { formatMinutes } from "@/lib/week/format";
import { ApiFailure, messageFor, searchRecipes, type SearchResult } from "./api";
import { Button } from "@/components/ui/Button";
import { loadSort, saveSort, SortControl, type SortMode } from "./SortControl";
import { DishCard, FindMyDishButton, lookUpDish, type DishState } from "./FindMyDish";

const SOURCES: { id: RecipeSource; label: string; detail: string }[] = [
  { id: "sites", label: "Big sites", detail: "Recipe sites we trust" },
  { id: "spoonacular", label: "Spoonacular", detail: "A recipe database" },
];

function metaParts(o: RecipeOption, first: boolean) {
  const rating = ratingLine(o);
  const minutes = o.totalMinutes !== null ? formatMinutes(o.totalMinutes) : null;
  return { loved: first && !!rating && isMostLoved(o), line: [rating, minutes].filter(Boolean).join(" · ") };
}

function MetaLine({
  loved,
  line,
  quick,
  usesUp,
  onSale,
  shares,
}: {
  loved: boolean;
  line: string;
  quick: string | null;
  usesUp: { strong: string; rest: string } | null;
  onSale: { strong: string; rest: string } | null;
  shares: string | null;
}) {
  return (
    <>
      {loved && (
        <span data-testid="result-loved" className="mt-0.5 block text-label font-semibold text-ink">
          Most loved
        </span>
      )}
      {line && (
        <span data-testid="result-meta" className="mt-0.5 block break-words text-label text-ink-soft">
          {line}
        </span>
      )}
      {quick && (
        <span data-testid="result-quick" className="mt-0.5 flex items-center gap-1 break-words text-label font-semibold text-ink">
          <Icon icon={Clock} size={18} />
          {quick}
        </span>
      )}
      {usesUp && (
        <span data-testid="result-uses-up" className="mt-0.5 block break-words text-label">
          <strong className="font-semibold text-ink">{usesUp.strong}</strong> <span className="text-ink">{usesUp.rest}</span>
        </span>
      )}
      {onSale && (
        <span data-testid="result-on-sale" className="mt-0.5 block break-words text-label">
          <strong className="font-semibold text-sale">{onSale.strong}</strong> <span className="text-sale">{onSale.rest}</span>
        </span>
      )}
      {shares && (
        <span data-testid="result-shares" className="mt-0.5 block break-words text-label text-ink">
          {shares}
        </span>
      )}
    </>
  );
}

/** The two sources as rows; choosing one closes the sheet. */
function SourceChoice({ source, onChoose }: { source: RecipeSource; onChoose: (s: RecipeSource) => void }) {
  const close = useSheetClose();
  return (
    <div className="bk-gutter pb-4">
      <RadioRows
        label="Where to look"
        name="recipe-source"
        options={SOURCES.map((s) => ({ value: s.id, label: s.label, detail: s.detail }))}
        value={source}
        onChange={(next) => {
          onChoose(next);
          close();
        }}
      />
    </div>
  );
}

/** Search the big recipe sites or Spoonacular, then pick a card. */
export function SearchTab({
  query,
  onQuery,
  source,
  onSource,
  hideResults,
  week,
  people,
  made,
  useUp,
  sales = [],
  onNeedWeek,
  picking,
  onPick,
  onSearchStart,
  onDishPhoto,
  quickOnly = false,
  onShowAll,
}: {
  query: string;
  onQuery: (q: string) => void;
  source: RecipeSource;
  onSource: (s: RecipeSource) => void;
  hideResults: boolean;
  /** Foods on this week's list from the other planned meals; null until known. */
  week: { foods: string[]; otherMeals: number } | null;
  /** The household; null until loaded, and then no card shows a flag. */
  people: Person[] | null;
  /** Source link → "You’ve made this. …" for recipes the household has eaten before. */
  made: Map<string, string>;
  /** The foods this week wants used up; a card that uses one says so. */
  useUp: string[];
  /**
   * This week's sales, only when they are current (else []). A card names the headline sale foods it uses (P8), allergen
   * cards too; no dollars, and the sort order never changes for it.
   */
  sales?: Sale[];
  /** Called when "Fits this week" is chosen, so the week is only read when it is wanted. */
  onNeedWeek: () => void;
  picking: boolean;
  onPick: (o: RecipeOption, img: HTMLImageElement | null) => void;
  onSearchStart: () => void;
  /** The browser-sized photo behind a found dish, or null when there is none. */
  onDishPhoto: (photo: Blob | null) => void;
  /** A busy night with the switch on: only quick results show, and a line says how many are hidden. */
  quickOnly?: boolean;
  /** "Show all": turns the switch off. */
  onShowAll?: () => void;
}) {
  const [result, setResult] = useState<SearchResult | null>(null);
  // "Show more": the query and page the cards on screen came from, and whether the next page is loading.
  const [more, setMore] = useState<{ query: string; page: number; loading: boolean; failed: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<{ message: string; guard: boolean } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [dish, setDish] = useState<DishState | null>(null);
  const [sort, setSort] = useState<SortMode>(loadSort);
  const thumbUrl = useRef<string | null>(null);

  useEffect(() => {
    if (sort === "fits") onNeedWeek();
  }, [sort, onNeedWeek]);

  useEffect(() => () => {
    if (thumbUrl.current) URL.revokeObjectURL(thumbUrl.current);
  }, []);

  async function findDish(file: File) {
    onSearchStart();
    onDishPhoto(null);
    setResult(null);
    setError(null);
    setLoading(true);
    setDish({ phase: "looking", url: "" });
    try {
      const { blob, result: found } = await lookUpDish(file, source, (_blob, url) => {
        if (thumbUrl.current) URL.revokeObjectURL(thumbUrl.current);
        thumbUrl.current = url;
        setDish({ phase: "looking", url });
      });
      const url = thumbUrl.current ?? "";
      if (!found.guess.isFood) {
        setDish({ phase: "notfood", url });
        return;
      }
      onQuery(found.guess.searchQuery);
      setResult({
        options: found.options,
        source: found.source ?? source,
        fellBack: !!found.fellBack,
        toppedUp: !!found.toppedUp,
      });
      onDishPhoto(blob);
      setDish({ phase: "found", url, guess: found.guess });
    } catch (e) {
      setDish({ phase: "error", url: thumbUrl.current, message: e instanceof Error ? e.message : messageFor(e) });
    } finally {
      setLoading(false);
    }
  }

  async function run(q: string, src: RecipeSource) {
    if (!q.trim()) return;
    setDish((d) => (d?.phase === "found" ? d : null));
    onSearchStart();
    setLoading(true);
    setError(null);
    try {
      const first = await searchRecipes(q.trim(), src);
      setResult(first);
      setMore(first.more && first.source === "sites" ? { query: q.trim(), page: 0, loading: false, failed: false } : null);
    } catch (e) {
      setResult(null);
      // The spend guard's answers are notices, not faults: no retry beside them.
      setError({ message: messageFor(e), guard: e instanceof ApiFailure && (e.kind === "cap" || e.kind === "slow" || e.kind === "busy" || e.kind === "source_limit") });
    } finally {
      setLoading(false);
    }
  }

  async function showMore() {
    if (!more || more.loading) return;
    const next = more.page + 1;
    setMore({ ...more, loading: true, failed: false });
    try {
      const got = await searchRecipes(more.query, "sites", next);
      setResult((r) => {
        if (!r) return r;
        const have = new Set(r.options.map((o) => o.url));
        return { ...r, options: [...r.options, ...got.options.filter((o) => !have.has(o.url))] };
      });
      setMore(got.more && next < 4 ? { query: more.query, page: next, loading: false, failed: false } : null);
    } catch {
      setMore({ ...more, loading: false, failed: true });
    }
  }

  const found = useMemo(() => result?.options ?? [], [result]);
  const foods = useMemo(() => week?.foods ?? [], [week]);
  const flagsByOption = useMemo(
    () => new Map<RecipeOption, Flag[]>(found.map((o) => [o, people ? flagsOf(o, people) : []])),
    [found, people],
  );
  // Fits this week puts dinners that use up this week's foods first, then by shared foods; with neither it is the
  // Most loved order. An allergen card still says what it uses up, but is never moved up for it.
  const ranked = useMemo(() => {
    const boost = (o: RecipeOption) => people !== null && !(flagsByOption.get(o) ?? []).some((f) => f.kind === "allergy");
    return sortByOverlap(found, foods, useUp, boost, usesFoods);
  }, [found, foods, useUp, people, flagsByOption]);
  const sorted = useMemo(() => {
    if (sort === "fits") return ranked;
    const byOption = new Map(ranked.map((r) => [r.option, r]));
    return found.map((option) => ({ option, shared: byOption.get(option)?.shared ?? [], usesUp: byOption.get(option)?.usesUp ?? [] }));
  }, [sort, ranked, found]);
  // On a busy night only the quick ones show. The results already on screen are filtered: no new request is made.
  const { shown, hidden } = useMemo(() => quickSplit(sorted, (x) => optionQuick(x.option), quickOnly), [sorted, quickOnly]);
  const hiddenWords = hiddenLine("results", shown.length, hidden);
  const options = found;
  const showsSpoonacular = options.some((o) => o.source === "spoonacular");

  const sourceLabel = SOURCES.find((x) => x.id === source)?.label ?? "Big sites";
  const searched = result?.source === "spoonacular" ? "Spoonacular" : "our sites";

  return (
    <div>
      <form
        className="bk-gutter mt-3 flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void run(query, source);
        }}
      >
        <TextField
          id="meal"
          label="What’s for dinner?"
          icon={Search}
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          enterKeyHint="search"
          autoComplete="off"
        />
        <div className="grid grid-cols-2 gap-2">
          <button type="submit" disabled={loading || !query.trim()} className={ghostButton}>
            Search
          </button>
          <FindMyDishButton busy={loading} onFile={(f) => void findDish(f)} />
        </div>
        <div>
          <button type="button" aria-haspopup="dialog" onClick={() => setChoosing(true)} className={quietLink}>
            Looking on: {sourceLabel}
            <Icon icon={ChevronRight} size={18} />
          </button>
        </div>
      </form>

      {choosing && (
        <Sheet label="Where to look" title="Where to look" onClose={() => setChoosing(false)}>
          <SourceChoice
            source={source}
            onChoose={(next) => {
              if (source === next) return;
              onSource(next);
              if (query.trim() && (result || error)) void run(query, next);
            }}
          />
        </Sheet>
      )}

      {!hideResults && dish && (
        <DishCard
          state={dish}
          onChangeName={() => {
            const input = document.getElementById("meal") as HTMLInputElement | null;
            input?.focus();
            input?.select();
          }}
        />
      )}

      {!hideResults && (
        <div className="bk-gutter mt-3" aria-live="polite">
          {loading && dish?.phase !== "looking" && (
            <ul aria-label="Searching" className="grid grid-cols-2 items-start gap-2">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <li key={i} className="rounded-md bg-surface">
                  <SkeletonTile crop="tile" />
                  <div className="px-2.5 py-2">
                    <SkeletonLines lines={2} size="small" />
                  </div>
                </li>
              ))}
              <li className="sr-only">
                <Loading label="Searching for recipes" />
              </li>
            </ul>
          )}
          {!loading && error &&
            (error.guard ? (
              <Banner role="alert" icon={Info}>
                {error.message}
              </Banner>
            ) : (
              <ErrorBanner message={error.message} actionLabel="Try again" onAction={() => void run(query, source)} />
            ))}
          {!loading && !result && !error && !dish && !query.trim() && (
            <EmptyState sentence="Search for a dinner, paste a recipe, or pick a favorite." />
          )}
          {!loading && result && (
            <>
              {result.fellBack && <p className="mb-2 text-small text-ink-soft">Nothing on the big sites, so here’s Spoonacular.</p>}
              {result.toppedUp && (
                <p className="mb-2 text-small text-ink-soft">Only a few on the big sites, so here are some from Spoonacular too.</p>
              )}
              {options.length === 0 ? (
                <p className="text-body text-ink">No recipes found on {searched}. Try other words, or paste a recipe.</p>
              ) : (
                <>
                  <SortControl
                    value={sort}
                    onChange={(m) => {
                      setSort(m);
                      saveSort(m);
                    }}
                  />
                  {sort === "fits" && week !== null && foods.length === 0 && (
                    <p data-testid="fits-empty" className="mt-2 text-small text-ink-soft">
                      {week.otherMeals === 0 ? "Add another dinner first to see what fits." : "Nothing on this week’s list to match yet."}
                    </p>
                  )}
                  {shown.length === 0 && hiddenWords ? (
                    <HiddenLine words={hiddenWords} onShowAll={onShowAll} boxed />
                  ) : (
                    <ul className="mt-3 grid grid-cols-2 items-start gap-2">
                      {shown.map(({ option: o, shared, usesUp }) => {
                        // The badge stays with the most-loved pick, wherever the sort puts it (and only if it is shown).
                        const m = metaParts(o, o === found[0]);
                        const flags = flagsByOption.get(o) ?? [];
                        const reason = optionQuick(o);
                        const quickLabel = reason ? QUICK_LABEL[reason] : null;
                        const onSale = saleFoodsIn(linesOf(o), sales);
                        const lines = cardLines({
                          quick: !!quickLabel,
                          usesUp: usesUp.length > 0,
                          onSale: onSale.length > 0,
                          shares: !!sharesLine(shared),
                          made: made.has(o.url),
                          allergy: flags.some((f) => f.kind === "allergy"),
                          dislike: flags.some((f) => f.kind === "dislike"),
                        });
                        const shares = lines.includes("shares") ? sharesLine(shared) : null;
                        const madeLine = lines.includes("made") ? (made.get(o.url) ?? null) : null;
                        const quick = lines.includes("quick") ? quickLabel : null;
                        const usesUpWords = lines.includes("usesUp") ? usesUpLine(usesUp) : null;
                        const onSaleWords = lines.includes("onSale") ? onSaleLine(onSale) : null;
                        return (
                          <li key={o.url}>
                            <button
                              type="button"
                              data-testid="result-card"
                              aria-label={`${o.title} · ${o.site}${m.loved ? ", Most loved" : ""}${m.line ? `, ${m.line}` : ""}${quick ? `, ${quick}` : ""}${usesUpWords ? `, ${usesUpWords.strong} ${usesUpWords.rest}` : ""}${onSaleWords ? `, ${onSaleWords.strong} ${onSaleWords.rest}` : ""}${shares ? `, ${shares}` : ""}${madeLine ? `, ${madeLine}` : ""}${people ? cardFlagText(o, people) : ""}`}
                              disabled={picking}
                              onClick={(e) => onPick(o, e.currentTarget.querySelector("img"))}
                              className="block w-full rounded-md bg-surface text-left text-ink bk-press"
                            >
                              <Photo
                                src={o.image}
                                name={o.title}
                                crop="tile"
                                hint={false}
                                className="rounded-t-md"
                                imgRef={(img) => {
                                  if (img) img.dataset.optionUrl = o.url;
                                }}
                              />
                              <span className="block px-2.5 py-2">
                                <span data-testid="result-title" className="line-clamp-2 break-words text-small font-semibold">
                                  {o.title}
                                </span>
                                <span data-testid="result-site" className="mt-0.5 block break-words text-label text-ink-soft">
                                  {o.site}
                                </span>
                                <MetaLine loved={m.loved} line={m.line} quick={quick} usesUp={usesUpWords} onSale={onSaleWords} shares={shares} />
                                {madeLine && (
                                  <span data-testid="result-made" className="mt-0.5 block break-words text-label text-ink">
                                    {madeLine}
                                  </span>
                                )}
                                {people && <FlagLines flags={flags} people={people} />}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {shown.length > 0 && hiddenWords && <HiddenLine words={hiddenWords} onShowAll={onShowAll} />}
                  {more && (
                    <div className="mt-4 flex flex-col items-start gap-2">
                      <Button variant="ghost" busy={more.loading} busyLabel="Finding more…" onClick={() => void showMore()}>
                        Show more recipes
                      </Button>
                      {more.failed && <p className="text-small text-ink-soft">Couldn’t find more just now. Try again.</p>}
                    </div>
                  )}
                </>
              )}
              {showsSpoonacular && (
                <p className="mt-3">
                  <a href="https://spoonacular.com" target="_blank" rel="noopener noreferrer" className={quietLink}>
                    Recipes from Spoonacular
                    <Icon icon={ChevronRight} size={18} />
                  </a>
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

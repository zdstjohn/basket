"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, MapPin } from "lucide-react";
import { BudgetSentence } from "@/components/BudgetSentence";
import { InstacartSend } from "@/components/InstacartSend";
import { AddItem } from "@/components/list/AddItem";
import { AllDone } from "@/components/list/AllDone";
import { displayName, ListRow } from "@/components/ListRow";
import { ListSheet } from "@/components/ListSheet";
import { StoreTabs } from "@/components/StoreTabs";
import { SwapSheet } from "@/components/SwapSheet";
import { useStoreSetup } from "@/components/StoreSetup";
import { useOfflineShell } from "@/components/useOfflineShell";
import { useWeekHref, useWeekPick } from "@/components/useWeekPick";
import { Banner, OfflineStrip } from "@/components/ui/Banner";
import { ButtonLink } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { ErrorBanner, Loading } from "@/components/ui/states";
import { useSayWeek } from "@/components/week/WeekScope";
import { WeekSwitch } from "@/components/week/WeekSwitch";
import { Toast } from "@/components/ui/Toast";
import type { Household } from "@/lib/db/rows";
import type { Store } from "@/lib/domain/list";
import { recommend } from "@/lib/domain/packages";
import { quantityOrCount } from "@/lib/domain/units";
import { addIdeas, readAdded, type AddIdea, type PricedIdea } from "@/lib/list/added";
import type { IngredientLine } from "@/lib/domain/types";
import { formatMoney } from "@/lib/domain/money-input";
import { checkedOffMessage, keysToCheck, keysToUntick } from "@/lib/list/check-all";
import { firstColumn, splitGotIt } from "@/lib/list/groups";
import { loadQueue } from "@/lib/list/offline";
import { reconnectedStrip, STRIP_MS } from "@/lib/list/offline-strip";
import { krogerStore } from "@/lib/kroger/banner";
import { estimateFor, shownStores, storeFor, storeLabel, safewayNote, toPriceMap } from "@/lib/list/prices";
import { reviewLines } from "@/lib/list/review";
import { tick } from "@/lib/motion/haptics";
import { useFlipList } from "@/lib/motion/flip";
import { writeList } from "@/lib/motion/list-write";
import { leaveWords, rise } from "@/lib/motion/moves";
import { prefersReducedMotion } from "@/lib/motion/motion";
import { barAboveNav, textAction } from "@/lib/ui";
import { OfflineError } from "@/lib/use-up/put-back";
import { backOnLine, USE_UP_COPY } from "@/lib/use-up/words";
import { listView, useWeekId, useWeekList } from "@/lib/useWeekList";

const PANEL = "list-panel";
/** How long the strike has to draw before the row leaves for "Got it". */
const MOVE_DELAY_MS = 300;
const heading = "mt-3 font-display text-title text-ink";

/** What the Instacart route's `ic` means. Each says only what Basket knows: nothing was sent, or try later. */
const IC_COPY: Record<string, string> = {
  not_authorized: "Instacart isn’t ready for Basket yet.",
  unavailable: "Instacart didn’t answer. Nothing was sent. Try again in a minute.",
  refused: "Instacart couldn’t read this list. Nothing was sent.",
  busy: "Instacart is busy. Try again in a minute.",
  slow: "Instacart didn’t answer in time. Try again in a moment.",
  empty: "Nothing to send to Instacart.",
};

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => a.size === b.size && [...a].every((k) => b.has(k));

export function ListScreen({ household, initialStore, ic }: { household: Household; initialStore?: string; ic?: string }) {
  const pick = useWeekPick();
  const weekHref = useWeekHref();
  const sayWeek = useSayWeek();
  const week = useWeekId(household);
  const router = useRouter();
  const { cartChains, safeway } = useStoreSetup();
  const kroger = krogerStore(household.kroger_location_name, cartChains);
  const list = useWeekList(household, week.id);
  const { items, totals, checked, priceSource, priceDetail, products, productMode } = list;
  // ?store= picks a tab only when that tab is shown (Safeway only with Instacart set up).
  const [store, setStore] = useState<Store>(() =>
    shownStores(safeway).find((s) => s === initialStore) ?? "fred_meyer",
  );
  // The Instacart route's answer (?ic=), said once: it is taken from the address on the first render only.
  const [icToast, setIcToast] = useState<string | null>(() => (safeway && ic && Object.hasOwn(IC_COPY, ic) ? IC_COPY[ic] : null));
  useEffect(() => {
    if (safeway && ic) router.replace(weekHref("/list?store=safeway"));
    // Only the address this screen opened with is cleared; a later ?ic= is a new page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [swapKey, setSwapKey] = useState<string | null>(null);
  // The swap the item sheet asked for: it opens once that sheet has finished closing.
  const swapAfterClose = useRef<string | null>(null);
  const [swapBusy, setSwapBusy] = useState(false);
  // What the last failed change was, so Retry can send it again; "refused" is a change the server turned down while offline.
  const [problem, setProblem] = useState<"save" | "refused" | null>(null);
  const retryRef = useRef<(() => Promise<void>) | null>(null);
  // A change was made while offline, so there is something to be sent when the signal returns.
  const [queued, setQueued] = useState(false);
  const view = listView({ weekFailed: week.failed && week.id === null, error: list.error, loading: list.loading, itemCount: list.items.length });
  const offlineReady = useOfflineShell(!list.loading && !list.error);

  const choiceOf = (canonical: string) => list.choices.find((c) => c.canonical === canonical);
  const open = openKey ? (items.find((i) => i.key === openKey) ?? null) : null;
  const swapping = swapKey ? (items.find((i) => i.key === swapKey) ?? null) : null;
  const here = useMemo(() => items.filter((i) => i.store === store), [items, store]);
  const toBuyHere = useMemo(() => here.filter((i) => !i.haveIt), [here]);
  // Which rows sit in "Got it". It starts equal to `checked` once the list has loaded (nothing slides on open) and
  // follows it 300 ms later (at once under reduced motion), so the strike draws before the row moves. The data write
  // has already happened at the tap; this only decides where the row is drawn.
  const [settled, setSettled] = useState<ReadonlySet<string>>(checked);
  const [primed, setPrimed] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const refocus = useRef<{ key: string; box: boolean } | null>(null);
  if (!primed && !list.loading) {
    setPrimed(true);
    setSettled(checked);
  }
  useEffect(() => {
    if (!primed || sameSet(settled, checked)) return;
    const t = setTimeout(
      () => {
        // The row is about to be remounted in its new list; note where focus is so it can be put back.
        const a = document.activeElement;
        const at = a instanceof HTMLElement ? a.closest<HTMLElement>("[data-flip-key]") : null;
        refocus.current =
          at && listRef.current?.contains(at) ? { key: at.getAttribute("data-flip-key") ?? "", box: a instanceof HTMLInputElement } : null;
        // An aisle with nothing left to find: its heading goes out over the top as the rows below close up.
        const staying = new Set(splitGotIt(toBuyHere, checked).toBuy.map((g) => `aisle:${g.id}`));
        listRef.current?.querySelectorAll<HTMLElement>('[data-flip-key^="aisle:"]').forEach((h) => {
          if (!staying.has(h.dataset.flipKey ?? "")) leaveWords(h);
        });
        setSettled(checked);
      },
      prefersReducedMotion() ? 0 : MOVE_DELAY_MS,
    );
    return () => clearTimeout(t);
  }, [primed, settled, checked, toBuyHere]);
  // A moved row is a new element, so keyboard and screen-reader focus would fall to the page: put it back on the same item.
  useLayoutEffect(() => {
    const want = refocus.current;
    refocus.current = null;
    if (!want?.key) return;
    const li = [...(listRef.current?.querySelectorAll<HTMLElement>("[data-flip-key]") ?? [])].find((e) => e.getAttribute("data-flip-key") === want.key);
    const target = li?.querySelector<HTMLElement>(want.box ? 'input[type="checkbox"]' : "button");
    if (target && document.activeElement !== target) target.focus({ preventScroll: true });
  }, [settled]);
  const { toBuy, gotIt } = useMemo(() => splitGotIt(toBuyHere, settled), [toBuyHere, settled]);
  const first = useMemo(() => firstColumn(toBuyHere), [toBuyHere]);
  useFlipList(listRef, `${store}|${toBuy.map((g) => g.items.map((i) => i.key).join(",")).join(";")}|${gotIt.map((i) => i.key).join(",")}`);
  // Just built on the week page: it writes itself in, once.
  useLayoutEffect(() => {
    if (view === "list") writeList(listRef.current);
  }, [view]);
  // The first thing in the cart brings its heading; the last one ends the list.
  const gotHeading = useRef<HTMLHeadingElement>(null);
  const done = view === "list" && toBuy.length === 0 && gotIt.length > 0;
  const [was, setWas] = useState({ done: true, store, justDone: false });
  const got = gotIt.length > 0;
  if (primed && (was.done !== done || was.store !== store))
    setWas({ done, store, justDone: done && !was.done && was.store === store });
  const hadGot = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!primed) return;
    if (got && hadGot.current === store) void rise(gotHeading.current, { delay: 80 });
    hadGot.current = got ? null : store;
  }, [primed, got, store]);
  const allStoresDone = useMemo(() => items.every((i) => i.haveIt || checked.has(i.key)), [items, checked]);
  const skipped = useMemo(() => here.filter((i) => i.haveIt), [here]);
  const reviewable = useMemo(() => reviewLines(items, products, checked).lines.length, [items, products, checked]);
  const toCheck = useMemo(() => keysToCheck(items, store, checked), [items, store, checked]);
  const [undo, setUndo] = useState<{ keys: string[]; id: number } | null>(null);
  const undoId = useRef(0);
  // What "I need it" on a row being used up said: back on the list, or no signal to send it.
  // The two toasts sit in the same place, so the newest wins: showing one clears the other.
  const [useUpToast, setUseUpToast] = useState<{ message: string; tone: "ok" | "bad"; id: number } | null>(null);
  const useUpToastId = useRef(0);

  // Typing into the add box: what is there to pick stands in for the list until something is added or the box is cleared.
  const [adding, setAdding] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [addToast, setAddToast] = useState<{ message: string; tone: "ok" | "bad"; undo?: string; id: number } | null>(null);
  const addToastId = useRef(0);
  const typing = adding.trim() !== "" && !!list.raw;
  const ideas = useMemo((): PricedIdea[] => {
    const raw = list.raw;
    if (!raw || adding.trim() === "") return [];
    const own = new Map<string, AddIdea>();
    for (const i of items) if (i.haveIt || checked.has(i.key)) own.set(i.canonical, { canonical: i.canonical, role: i.role });
    for (const s of raw.staples) own.set(s.canonical, { canonical: s.canonical, role: s.role });
    for (const c of raw.alwaysHave) if (!own.has(c)) own.set(c, { canonical: c, role: readAdded(c)?.role ?? "other" });
    const onList = new Set(items.filter((i) => !i.haveIt && !checked.has(i.key)).map((i) => i.canonical));
    const prices = toPriceMap(raw.prices);
    const stores = new Map(raw.itemStores);
    const one = quantityOrCount(1, "each");
    return addIdeas(adding, [...own.values()], onList).map((idea) => {
      const at = storeFor(idea.canonical, idea.role, stores, raw.categoryStore, { safeway });
      const found = productMode && at === "fred_meyer" ? raw.matches?.find((m) => m.locationId === raw.locationId && m.canonical === idea.canonical) : undefined;
      let cents = productMode && at === "fred_meyer" ? null : estimateFor(prices, idea.canonical, one, at);
      try {
        if (found) cents = recommend(idea.canonical, [one], found.candidates, { chosenUpc: choiceOf(idea.canonical)?.upc ?? null, count: null }).pick?.totalCents ?? null;
      } catch {
        // A saved search that can't be read says no price.
      }
      return { ...idea, store: at, cents };
    });
    // choiceOf reads list.choices, which is part of list.raw.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.raw, adding, items, checked, productMode, safeway]);

  const sayAdd = (message: string, tone: "ok" | "bad", undoOf?: string) => {
    setUndo(null);
    setUseUpToast(null);
    setAddToast({ message, tone, undo: undoOf, id: ++addToastId.current });
  };

  async function addLine(line: IngredientLine | null) {
    if (!line) return sayAdd("Type what you need, like milk.", "bad");
    const name = displayName(line.canonical);
    const there = items.find((i) => i.canonical === line.canonical && !i.haveIt && !checked.has(i.key));
    if (there && line.amount === 1 && line.unit === "each") {
      setAdding("");
      setStore(there.store);
      return sayAdd(`${name} is already on your list.`, "ok");
    }
    setAddBusy(true);
    try {
      const answer = await list.addItem(line);
      setAdding("");
      if (list.raw) setStore(storeFor(line.canonical, line.role, new Map(list.raw.itemStores), list.raw.categoryStore, { safeway }));
      sayAdd(answer === "there" && there ? `${name} is already on your list.` : `${name} is on your list.`, "ok", answer === "added" ? line.canonical : undefined);
    } catch (e) {
      sayAdd(e instanceof OfflineError ? "You’re offline. Connect to add this." : "That didn’t save. Try again.", "bad");
    } finally {
      setAddBusy(false);
    }
  }

  async function takeOff(canonical: string) {
    try {
      await list.takeOff(canonical);
      setAddToast(null);
    } catch (e) {
      sayAdd(e instanceof OfflineError ? "You’re offline. Connect to change this." : "That didn’t save. Try again.", "bad");
    }
  }

  // The stores with something on this list. One store needs no tabs; the one on screen always has its own.
  const usedStores = useMemo(() => {
    const used = new Set(items.map((i) => i.store));
    return shownStores(safeway).filter((s) => used.has(s) || s === store);
  }, [items, safeway, store]);

  // The status line under the tabs. "Saved" is said only when every change made offline went through.
  const [net, setNet] = useState({ offline: false, refusalsThen: 0 });
  const [strip, setStrip] = useState<"offline" | "saved" | "back" | null>(null);
  if (list.offline !== net.offline) {
    setNet({ offline: list.offline, refusalsThen: list.offline ? list.refusals : net.refusalsThen });
    if (list.offline) setStrip("offline");
    else {
      const refused = list.refusals > net.refusalsThen;
      setStrip(reconnectedStrip({ queueLeft: loadQueue(household.id).length, refused, sent: queued }));
      if (refused) setProblem("refused");
      setQueued(false);
    }
  }
  // A sheet whose item has left the list is gone: its key must not wake it up if the item comes back.
  if (openKey && !open) setOpenKey(null);
  if (swapKey && !swapping) setSwapKey(null);
  useEffect(() => {
    if (!openKey && !open) swapAfterClose.current = null;
  }, [openKey, open]);
  useEffect(() => {
    if (strip !== "saved" && strip !== "back") return;
    const t = setTimeout(() => setStrip(null), STRIP_MS);
    return () => clearTimeout(t);
  }, [strip]);

  function checkOffAll() {
    const keys = toCheck;
    if (keys.length === 0) return;
    void run(() => list.updateMany(keys, { checked: true }), true);
    setUseUpToast(null);
    setAddToast(null);
    setUndo({ keys, id: ++undoId.current });
  }

  function undoCheckOff() {
    if (!undo) return;
    const keys = keysToUntick(undo.keys, checked);
    setUndo(null);
    if (keys.length > 0) void run(() => list.updateMany(keys, { checked: false }), true);
  }

  async function run(fn: () => Promise<void>, change = false) {
    setProblem(null);
    if (change && (list.offline || (typeof navigator !== "undefined" && navigator.onLine === false))) setQueued(true);
    try {
      await fn();
    } catch {
      // Only a change that failed can be retried; an older failure must never re-send a newer change.
      retryRef.current = fn;
      setProblem("save");
    }
  }

  /** "I need it" on a row a use-it-up food covers. Offline nothing is sent and Retry could not help, so the toast says so instead. */
  function needIt(item: (typeof items)[number]) {
    void run(async () => {
      try {
        await list.needIt(item);
      } catch (e) {
        if (!(e instanceof OfflineError)) throw e;
        setUndo(null);
        setAddToast(null);
        setUseUpToast({ message: USE_UP_COPY.offlineNeedIt, tone: "bad", id: ++useUpToastId.current });
        return;
      }
      setUndo(null);
      setAddToast(null);
      setUseUpToast({ message: backOnLine(item.canonical), tone: "ok", id: ++useUpToastId.current });
    });
  }

  /** Runs a swap-sheet action with the sheet's buttons held; a failure is said in the sheet or under the list. */
  async function whileBusy(fn: () => Promise<void>, rethrow = false) {
    setSwapBusy(true);
    try {
      await fn();
    } catch (e) {
      if (rethrow) throw e;
      retryRef.current = () => whileBusy(fn);
      setProblem("save");
    } finally {
      setSwapBusy(false);
    }
  }

  const row = (i: (typeof items)[number]) => (
    <ListRow
      key={i.key}
      item={i}
      people={list.people}
      checked={checked.has(i.key)}
      source={priceSource[i.key]}
      detail={priceDetail[i.key]}
      product={products[i.key]}
      productMode={productMode}
      storeName={kroger.name}
      organicTag={list.preferOrganic}
      lookingUp={!list.offline && !list.stalePrices}
      onToggle={(c) => {
        tick();
        void run(() => list.update(i.key, { checked: c }), true);
      }}
      onOpen={() => setOpenKey(i.key)}
    />
  );

  // Rows with no product yet: said once, over the list, with one way to fix them.
  const unmatched = productMode && store === "fred_meyer" ? toBuyHere.filter((i) => products[i.key] && !products[i.key].pick && i.estimateCents === null && !checked.has(i.key)) : [];
  // Known before the list is, so it never pushes the first aisle down when the list arrives.
  const showChooseStore = store === "fred_meyer" && (view === "list" ? !productMode : view === "skeleton" && !household.kroger_location_id);
  const nothingHere = toBuy.length === 0 && gotIt.length === 0;

  return (
    <section
      data-live={list.live ? "on" : undefined}
      data-offline-ready={offlineReady ? "on" : undefined}
      className="flex flex-1 flex-col"
    >
      {/* On a phone the two weeks sit under the title; on a laptop they share its line. */}
      <div className="wide:flex wide:items-end wide:justify-between wide:gap-x-6 [&>[data-bk-header]]:wide:flex-1">
        <ScreenHeader title="Shopping list" />
        <div className="bk-gutter pb-1 wide:pb-2">
          <WeekSwitch household={household} />
        </div>
      </div>

      {view !== "error" && (
        <div className="bk-gutter pt-2">
          <AddItem
            text={adding}
            onText={setAdding}
            ideas={ideas}
            kroger={kroger}
            busy={addBusy || !list.raw}
            onAddTyped={() => void addLine(readAdded(adding))}
            onAddIdea={(i) => void addLine({ canonical: i.canonical, role: i.role, amount: 1, unit: "each" })}
          />
        </div>
      )}

      <div className={typing ? "hidden" : "contents"}>
      <StoreTabs stores={usedStores} active={store} onChange={setStore} byStore={totals.byStore} panelId={PANEL} kroger={kroger} pending={view === "skeleton"} />

      <div className="bk-gutter">
        <div className={strip ? "pt-2" : undefined}>
          <OfflineStrip state={strip} />
        </div>
        <div role="status" className={list.stalePrices ? "pt-2" : undefined}>
          {list.stalePrices && (
            <Banner role={null} icon={Clock}>
              {kroger.name} prices may be out of date.
            </Banner>
          )}
        </div>
        {showChooseStore && (
          <div className="pt-2">
            <Banner icon={MapPin}>
              Choose your store in{" "}
              <Link href="/household#stores" className="-my-3 py-3 font-semibold text-ink underline">
                Household
              </Link>{" "}
              to see real products and prices.
            </Banner>
          </div>
        )}
        {problem && (
          <div className="pt-2">
            {problem === "refused" ? (
              <ErrorBanner message="Some changes didn’t save." />
            ) : (
              <ErrorBanner
                message="Couldn’t save. Try again."
                actionLabel="Retry"
                onAction={() => {
                  const again = retryRef.current;
                  if (again) void run(again);
                }}
              />
            )}
          </div>
        )}
      </div>

      <div ref={listRef} {...(usedStores.length > 1 ? { role: "tabpanel", "aria-labelledby": `${PANEL}-tab-${store}` } : { role: "region", "aria-label": storeLabel(store, kroger) })} id={PANEL} className="bk-gutter flex flex-col">
        {view === "error" ? (
          <div className="pt-4">
            <ErrorBanner
              message="Couldn’t load your list."
              actionLabel="Try again"
              onAction={() => {
                week.retry();
                void list.reload();
              }}
            />
          </div>
        ) : view === "skeleton" ? (
          <div className="pt-4">
            <Loading label="Loading your list…" />
            <div aria-hidden="true" className="bk-skeleton min-h-48 rounded-md" />
          </div>
        ) : view === "empty" ? (
          <div className="flex flex-col items-start gap-3 py-8">
            <p className="text-body text-ink">Your list is clear.</p>
            <ButtonLink variant="ghost" href={weekHref("/week")}>
              {sayWeek("Plan this week")}
            </ButtonLink>
          </div>
        ) : (
          <>
            {unmatched.length > 0 && (
              <div data-testid="need-product" className="bk-split mt-4 items-center rounded-md bg-surface px-[var(--bk-photo-gap)] py-2">
                <p className="min-w-0 text-small text-ink">
                  <strong className="block font-bold">
                    {unmatched.length} {unmatched.length === 1 ? "item needs" : "items need"} a product
                  </strong>
                  {unmatched.length === 1 ? "It isn’t in the total yet." : "They aren’t in the total yet."}
                </p>
                <button type="button" className={`${textAction} shrink-0`} onClick={() => setSwapKey(unmatched[0].key)}>
                  {unmatched.length === 1 ? "Match it" : "Match them"}
                </button>
              </div>
            )}
            {nothingHere && <p className="pt-4 text-body text-ink">Nothing to buy at {storeLabel(store, kroger)} {sayWeek("this week")}.</p>}
            {done && <AllDone key={store} words={allStoresDone ? "That’s everything." : `That’s everything at ${storeLabel(store, kroger)}.`} weekId={week.id} fresh={was.justDone} />}
            {/* A laptop: two columns, each its own length, down the first and then the second. A phone or a tablet held upright: one column. */}
            <div className="wide:grid wide:grid-cols-2 wide:items-start wide:gap-x-12">
              {[true, false].map((isFirst) => (
                <div key={String(isFirst)}>
                  {toBuy.filter((g) => first.has(g.id) === isFirst).map((g) => (
                    <div key={g.id} data-testid="list-group">
                      <h2 data-flip-key={`aisle:${g.id}`} className={heading}>{g.title}</h2>
                      <ul>{g.items.map(row)}</ul>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            {toBuyHere.length > 0 && (
              <div className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-x-3">
                <p data-testid="store-total" className="bk-price text-small text-ink-soft">
                  {storeLabel(store, kroger)}: {formatMoney(totals.byStore[store].cents)}
                </p>
                {toCheck.length > 0 && (
                  <button type="button" className={textAction} onClick={checkOffAll}>
                    Check off all ({toCheck.length})
                  </button>
                )}
              </div>
            )}
            {gotIt.length > 0 && (
              <section aria-labelledby={`${PANEL}-got-it`}>
                <h2 ref={gotHeading} id={`${PANEL}-got-it`} className={heading}>
                  {`Got it, ${gotIt.length}`}
                </h2>
                <ul>{gotIt.map(row)}</ul>
              </section>
            )}
            {skipped.length > 0 && (
              <details data-testid="skipped" className="mt-6">
                <summary className="flex min-h-11 cursor-pointer items-center text-small font-semibold text-ink-soft">
                  Skipped, you have them ({skipped.length})
                </summary>
                <ul>{skipped.map(row)}</ul>
              </details>
            )}
          </>
        )}
      </div>

      </div>

      {/* Room under the last row for the Undo message, so it never covers a row that can't scroll clear of it. */}
      <div className={`mt-auto ${undo || addToast ? "pt-16" : ""}`} />
      <div data-testid="list-bar" className={`${barAboveNav} ${typing ? "hidden!" : ""} flex flex-col gap-2 wide:grid wide:grid-cols-[minmax(0,1fr)_20rem] wide:items-center wide:gap-x-6`}>
        <BudgetSentence
          totalCents={totals.totalCents}
          targetCents={household.budget_cents}
          cushionCents={household.cushion_cents}
          exact={productMode && list.safewayCounted === 0}
          missing={totals.missingEstimates}
          extraNote={safewayNote(list.safewayCounted)}
          totalTestId="list-total"
          pending={view === "skeleton"}
        />
        {safeway && store === "safeway" && view === "list" && <InstacartSend items={here} checked={checked} week={pick} />}
        {store === "fred_meyer" && productMode && reviewable > 0 && kroger.canSendCart && (
          <div className="flex flex-col gap-2">
            <ButtonLink variant="main" href={weekHref("/list/review")} aria-label={`Review and send to ${kroger.name}`}>
              Review and send
            </ButtonLink>
            <p className="text-center text-meta text-ink-soft">Basket never places an order.</p>
          </div>
        )}
        {store === "fred_meyer" && productMode && reviewable > 0 && !kroger.canSendCart && (
          <p className="text-small text-ink-soft">
            Basket can’t send to a {kroger.name} cart yet. Shop this list in the {kroger.name} app or at the store.
          </p>
        )}
      </div>

      {undo && (
        <Toast
          key={undo.id}
          message={checkedOffMessage(undo.keys.length)}
          tone="ok"
          action={{ label: "Undo", onAction: undoCheckOff }}
          ms={8000}
          onDone={() => setUndo(null)}
          testId="check-all-undo"
          focusAction
        />
      )}

      {addToast && (
        <Toast
          key={addToast.id}
          message={addToast.message}
          tone={addToast.tone}
          action={addToast.undo ? { label: "Undo", onAction: () => void takeOff(addToast.undo ?? "") } : undefined}
          onDone={() => setAddToast(null)}
          testId="added-toast"
        />
      )}

      {icToast && <Toast message={icToast} tone={ic === "empty" ? "ok" : "bad"} onDone={() => setIcToast(null)} testId="instacart-answer" />}

      {useUpToast && (
        <Toast
          key={useUpToast.id}
          message={useUpToast.message}
          tone={useUpToast.tone}
          onDone={() => setUseUpToast(null)}
          testId="use-up-back"
        />
      )}

      {open && (
        <ListSheet
          item={open}
          people={list.people}
          kroger={kroger}
          onClose={() => {
            setOpenKey(null);
            const next = swapAfterClose.current;
            swapAfterClose.current = null;
            if (next) setSwapKey(next);
          }}
          onHave={(have) => void run(() => list.update(open.key, { have_it: have }), true)}
          onNeed={() => needIt(open)}
          onTakeOff={() => void takeOff(open.canonical)}
          onMove={(s) => void run(() => list.moveItem(open, s))}
          onPrice={(cents) => list.setPrice(open, cents)}
          hasProduct={!!products[open.key]?.pick}
          product={products[open.key]?.pick ?? null}
          canSwap={productMode && open.store === "fred_meyer" && !open.haveIt && !!products[open.key]?.pick}
          canFind={productMode && open.store === "fred_meyer" && !open.haveIt && !!products[open.key] && !products[open.key]?.pick}
          onSwap={() => {
            swapAfterClose.current = open.key;
          }}
          onBudget={(outside) => void run(() => list.update(open.key, { outside_budget: outside }), true)}
        />
      )}

      {swapping && (
        <SwapSheet
          item={swapping}
          people={list.people}
          storeName={kroger.name}
          rec={products[swapping.key] ?? { pick: null, options: [], cheapestUpc: null, usualMissing: false }}
          searchTerm={choiceOf(swapping.canonical)?.searchTerm ?? null}
          usualUpc={choiceOf(swapping.canonical)?.upc ?? null}
          hasChoice={!!choiceOf(swapping.canonical)}
          busy={swapBusy}
          onClose={() => setSwapKey(null)}
          onChoose={(upc) => {
            void run(() => list.chooseProduct(swapping, upc));
          }}
          onSearch={(term) => whileBusy(() => list.searchWith(swapping, term), true)}
          onReset={() => {
            void run(() => list.resetChoice(swapping));
          }}
        />
      )}
    </section>
  );
}

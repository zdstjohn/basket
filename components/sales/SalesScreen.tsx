"use client";

import { useState, type ReactElement } from "react";
import { DinnerTiles } from "@/components/DinnerTiles";
import { ButtonLink } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import { toMeal } from "@/lib/db/queries/meals";
import { useStoreSetup } from "@/components/StoreSetup";
import type { Household } from "@/lib/db/rows";
import type { Sale } from "@/lib/domain/sales";
import { headlineSales } from "@/lib/sales/dinners";
import { allergicTo, groupIndexOf } from "@/lib/sales/view";
import { GROUPS } from "@/lib/list/groups";
import { foodsCount, offlineLine, SALES_COPY, savesWords, showAll, staleLine, storeLine } from "@/lib/sales/words";
import { noOpenLine, USE_UP_COPY } from "@/lib/use-up/words";
import { dayNote } from "@/lib/week/note";
import { quietLink, screenEndOutside } from "@/lib/ui";
import { SaleRow } from "./SaleRow";
import { SaleSheet } from "./SaleSheet";
import { useSalesScreen } from "./useSalesScreen";

const SHOWN = 3;

/**
 * The sales under their aisle titles, each title once. Aisles keep the order they first appear in (the view's order),
 * and inside an aisle the foods that match a household allergy go last (P22).
 */
function runs(sales: Sale[], allergic: (food: string) => boolean): { title: string; sales: Sale[] }[] {
  const byTitle = new Map<string, Sale[]>();
  for (const sale of sales) {
    const title = (GROUPS[groupIndexOf(sale.food)] ?? GROUPS[GROUPS.length - 1]).title;
    const list = byTitle.get(title);
    if (list) list.push(sale);
    else byTitle.set(title, [sale]);
  }
  return [...byTitle].map(([title, list]) => ({
    title,
    sales: [...list.filter((x) => !allergic(x.food)), ...list.filter((x) => allergic(x.food))],
  }));
}

/**
 * On sale this week: the saved dinners that use this week's real sales, what's on sale, and how we know. Only headline
 * sales of the household's kind are named anywhere here (a kind miss, a pantry basic or under 50¢ off never is).
 */
export function SalesScreen({ household }: { household: Household }): ReactElement {
  const s = useSalesScreen(household);
  const { cartChains } = useStoreSetup();
  const { view } = s;
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);

  const headline = headlineSales(view.sales);
  // Sales none of which may be named are, on this screen, nothing on sale.
  const state = view.state === "ready" && headline.length === 0 ? "nothing" : view.state;
  const hasPrices = view.checkedOn !== null && (state === "ready" || state === "nothing");
  const thin = state === "ready" && view.current && headline.some((x) => x.weeks === 0);
  const openSale = open ? headline.find((x) => x.food === open) ?? null : null;

  const dinners = s.dinners ?? [];
  const shown = all ? dinners : dinners.slice(0, SHOWN);

  return (
    <section className={`flex flex-1 flex-col ${screenEndOutside}`}>
      <ScreenHeader stacked title={SALES_COPY.title} back={{ href: "/week", label: "Back" }} />

      <div className="bk-gutter flex flex-col gap-6 pt-2">
        {hasPrices && view.checkedOn && (
          <div className="flex flex-col gap-1 text-small text-ink-soft">
            <p>{storeLine(s.locationName, view.checkedOn, s.today, cartChains)}</p>
            {thin && <p>{SALES_COPY.thin}</p>}
            {!view.current && <p>{staleLine(view.checkedOn)}</p>}
            {view.offline && <p>{offlineLine(view.checkedOn, s.today)}</p>}
          </div>
        )}

        {state === "no_store" && (
          <div className="flex flex-col items-start gap-3 rounded-md bg-surface shadow-card p-4">
            <p className="text-body font-semibold text-ink">{SALES_COPY.noStoreTitle}</p>
            <p className="text-small text-ink-soft">{SALES_COPY.noStoreBody}</p>
            <ButtonLink variant="ghost" href="/household#stores">
              {SALES_COPY.openHousehold}
            </ButtonLink>
          </div>
        )}

        {(state === "none_yet" || (state === "nothing" && view.current)) && (
          <div className="flex flex-col gap-1">
            <p className="text-body font-semibold text-ink">
              {state === "none_yet" ? SALES_COPY.noneYetTitle : SALES_COPY.nothingTitle}
            </p>
            <p className="text-small text-ink-soft">{state === "none_yet" ? SALES_COPY.noneYetBody : SALES_COPY.nothingBody}</p>
          </div>
        )}

        {/* Old prices with nothing on sale say nothing about this week: only when we check next (M1). */}
        {state === "nothing" && !view.current && <p className="text-body text-ink">{SALES_COPY.noneYetBody}</p>}

        {state === "error" && (
          <ErrorBanner message={SALES_COPY.loadFailed} actionLabel={SALES_COPY.tryAgain} onAction={view.reload} />
        )}

        {state === "loading" && (
          <>
            <Loading label="Loading sales" />
            <div className="flex flex-col gap-3">
              <h2 className="font-display text-title text-ink">{SALES_COPY.dinners}</h2>
              <SkeletonLines lines={3} size="small" />
            </div>
            <div className="flex flex-col gap-3">
              <h2 className="font-display text-title text-ink">{SALES_COPY.foods}</h2>
              <SkeletonLines lines={3} size="small" />
            </div>
          </>
        )}

        {state === "ready" && (
          <>
            <div className="flex flex-col gap-3">
              <h2 className="font-display text-title text-ink">{SALES_COPY.dinners}</h2>
              {s.dinners === null ? (
                s.dinnersFailed ? (
                  view.offline ? null : (
                    <ErrorBanner message={SALES_COPY.loadFailed} actionLabel={SALES_COPY.tryAgain} onAction={view.reload} />
                  )
                ) : (
                  <SkeletonLines lines={3} size="small" />
                )
              ) : dinners.length === 0 ? (
                <p className="text-body text-ink">{SALES_COPY.noDinners}</p>
              ) : (
                <>
                  <DinnerTiles
                    dinners={shown.map(({ row, saving }) => {
                      const words = savesWords(saving);
                      const note = dayNote(toMeal(row), s.people, null, row.source_url);
                      return {
                        row,
                        line: (
                          <>
                            {words && (
                              <span data-testid="sale-saves" className="block text-label text-sale">
                                <strong className="font-semibold">{words.strong}</strong>
                                {words.joiner}
                                {words.rest}
                              </span>
                            )}
                            {note && (
                              <span data-testid="sale-note" className="block text-label text-ink-soft">
                                {note}
                              </span>
                            )}
                          </>
                        ),
                      };
                    })}
                    itemTestId="sale-dinner"
                    toastTestId="sales-plan"
                    anywayLabel={USE_UP_COPY.anyway}
                    photos={s.photos}
                    people={s.people}
                    verdicts={s.verdicts}
                    dinnerDates={s.dinnerDates}
                    today={s.today}
                    nextNight={s.nextNight}
                    offline={view.offline}
                    plan={s.plan}
                  />
                  {!all && dinners.length > SHOWN && (
                    <button type="button" className={`${quietLink} self-start bk-press`} onClick={() => setAll(true)}>
                      {showAll(dinners.length)}
                    </button>
                  )}
                  {s.nextNight === null && <p className="text-small text-ink-soft">{noOpenLine(s.everyNightPlanned)}</p>}
                </>
              )}
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-display text-title text-ink">{SALES_COPY.foods}</h2>
                <span className="text-small text-ink-soft">{foodsCount(headline.length)}</span>
              </div>
              {runs(headline, allergicTo(s.people)).map((group) => (
                <div key={group.title} className="flex flex-col">
                  <h3 className="text-small font-semibold text-ink-soft">{group.title}</h3>
                  <ul className="flex flex-col divide-y divide-line">
                    {group.sales.map((sale) => (
                      <li key={sale.food}>
                        <SaleRow sale={sale} onOpen={() => setOpen(sale.food)} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <p className="text-small text-ink-soft">{SALES_COPY.rule}</p>
            </div>
          </>
        )}
      </div>

      {openSale && (
        <SaleSheet
          sale={openSale}
          dinners={dinners}
          people={s.people}
          current={view.current}
          nextNight={s.nextNight}
          slot={s.slot}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}

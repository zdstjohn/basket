"use client";

import { BudgetSentence } from "@/components/BudgetSentence";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import type { Household } from "@/lib/db/rows";
import { cookNightOf, cookState } from "@/lib/domain/leftovers";
import { popularity } from "@/lib/domain/method";
import { budgetSwapLine, meterNote, PLAN_COPY, reasonLine } from "@/lib/domain/plan-words";
import { householdServings } from "@/lib/domain/portions";
import { lastHad, latestAnswer } from "@/lib/domain/verdicts";
import type { Day } from "@/lib/domain/weeks";
import { screenEnd } from "@/lib/ui";
import { formatMinutes } from "@/lib/week/format";
import { leftoverRowNote } from "@/lib/week/leftover-copy";
import { dayNote } from "@/lib/week/note";
import { NewRecipesControl } from "./NewRecipesControl";
import { PlanNight, type PlanNightProps } from "./PlanNight";
import { usePlanDraft } from "./usePlanDraft";

type Plan = ReturnType<typeof usePlanDraft>;

/** What one night shows, from the week as it is and the draft. */
function nightProps(plan: Plan, day: Day): PlanNightProps {
  const { session, meals, people, slot, weekMeals } = plan;
  const busy = plan.busy.includes(day);

  const row = weekMeals.find((w) => w.day === day && w.slot === slot);
  if (row) {
    const pm = meals.get(row.meal_id);
    if (row.leftover_of) {
      const cook = cookNightOf(weekMeals, row);
      const name = pm?.meal.name ?? "";
      const what = cook && pm ? leftoverRowNote(name, cook.day as Day) : name;
      return { kind: "leftovers", day, mealName: name, photo: pm?.photo ?? null, note: [what, PLAN_COPY.nothingToBuy].filter(Boolean).join(" · ") };
    }
    if (!pm) return { kind: "fixed", day, name: PLAN_COPY.alreadyPlanned, photo: null, note: "" };
    const servings = row.servings_override === null ? null : Number(row.servings_override);
    const double = cookState(row, weekMeals, householdServings(people)).kind === "double";
    const note = [PLAN_COPY.alreadyPlanned, dayNote(pm.meal, people, servings, pm.sourceUrl, double)].filter(Boolean).join(" · ");
    return { kind: "fixed", day, name: pm.meal.name, photo: pm.photo, note };
  }

  if (!session) return { kind: "past", day };
  if (session.findingDays.includes(day)) return { kind: "finding", day, busy };
  const night = session.nights.find((n) => n.day === day);
  if (!night) return { kind: "past", day };
  if (night.kind === "open") return { kind: "open", day, busy, why: night.why, slot };

  const pm = meals.get(night.mealId);
  if (!pm) return { kind: "past", day };
  const drafts = session.nights.filter((n) => n.kind === "draft");
  const most = Math.max(...drafts.map((n) => (n.kind === "draft" && n.addsCents !== null ? n.addsCents : -1)));
  const minutes = pm.facts.totalMinutes;
  return {
    kind: "draft",
    day,
    busy,
    name: pm.meal.name,
    photo: pm.photo,
    reason: reasonLine(night.points, {
      day,
      people,
      verdict: latestAnswer(plan.verdicts, night.mealId),
      lastHad: lastHad(plan.dinners, night.mealId, plan.today),
      minutes,
      loved: night.isNew ? popularity(pm.facts) : null,
      drafted: drafts.length,
      priciest: night.addsCents !== null && night.addsCents === most,
    }),
    note: [dayNote(pm.meal, people, null, pm.sourceUrl), minutes !== null ? formatMinutes(minutes) : null, night.isNew ? pm.site : null]
      .filter(Boolean)
      .join(" · "),
    addsCents: night.addsCents,
    pricing: plan.cost.pricing,
    exhausted: night.exhausted === true,
    slot,
    onTryAnother: () => plan.tryAnother(day),
  };
}

/** Plan my week: a draft of the open nights, nothing saved until "Use this week". */
export function PlanScreen({ household }: { household: Household }) {
  const plan = usePlanDraft(household);
  const { state, session, cost } = plan;
  const drafted = session ? session.nights.filter((n) => n.kind === "draft").length : 0;
  const swapLine = session ? budgetSwapLine(session.budgetSwapped) : null;
  const firstOpen = plan.open[0];

  return (
    <div className="flex flex-1 flex-col">
      <ScreenHeader
        title="Plan my week"
        back={{ href: "/week", label: "Close", icon: "close" }}
        below={
          state === "ready" || state === "loading" ? (
            <div className="flex flex-col gap-2">
              <p className="text-small text-ink-soft">{PLAN_COPY.draftSub}</p>
              {session?.restored && (
                <div className="flex items-center justify-between gap-3">
                  <p className="text-small text-ink-soft">{PLAN_COPY.restored}</p>
                  <Button variant="ghost" onClick={plan.startOver}>
                    {PLAN_COPY.startOver}
                  </Button>
                </div>
              )}
            </div>
          ) : undefined
        }
      />

      <div className={`bk-gutter flex flex-col gap-4 pt-2 ${screenEnd}`}>
        {state === "error" && <ErrorBanner message={PLAN_COPY.loadFailed} actionLabel="Try again" onAction={plan.retry} />}
        {state === "offline" && <ErrorBanner message={PLAN_COPY.offlineOpen} actionLabel="Try again" onAction={plan.retry} />}

        {state === "empty" && (
          <section className="flex flex-col items-start gap-2 py-4">
            <h2 className="text-heading text-ink">{PLAN_COPY.nothingHead}</h2>
            <p className="text-small text-ink-soft">{PLAN_COPY.nothingBody}</p>
            <ButtonLink
              variant="ghost"
              className="mt-2 w-full"
              href={firstOpen ? `/week/add?day=${firstOpen}&slot=${plan.slot}` : "/week"}
            >
              {PLAN_COPY.findDinner}
            </ButtonLink>
          </section>
        )}

        {state === "loading" && (
          <div className="flex flex-col gap-2">
            {plan.days.map((d) => (
              <div key={d} className="rounded-md bg-surface p-3">
                <SkeletonLines lines={2} size="small" />
              </div>
            ))}
            <Loading label="Working out your week" />
          </div>
        )}

        {state === "ready" && session && (
          <>
            <div className="flex flex-col gap-1">
              <BudgetSentence
                totalCents={cost.cents}
                targetCents={household.budget_cents}
                cushionCents={household.cushion_cents}
                exact={cost.exact}
                totalTestId="plan-total"
              />
              {meterNote({ drafted, exact: cost.exact, pricing: cost.pricing, unpriced: cost.unpriced }).map((line) => (
                <p key={line} className="text-small text-ink-soft">
                  {line}
                </p>
              ))}
              <p role="status" data-testid="plan-budget-swap" className="text-small text-ink">
                {swapLine ?? ""}
              </p>
            </div>

            <NewRecipesControl count={session.newCount} none={session.newState === "none"} onChange={plan.setNewCount} />

            <ol aria-label="Dinners" className="flex flex-col gap-2">
              {plan.days.map((d) => (
                <PlanNight key={d} {...nightProps(plan, d)} />
              ))}
            </ol>
          </>
        )}
      </div>
    </div>
  );
}

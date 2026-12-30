"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { safewayNote } from "@/lib/list/prices";
import { BudgetSentence } from "@/components/BudgetSentence";
import { useStoreSetup } from "@/components/StoreSetup";
import { krogerStore } from "@/lib/kroger/banner";
import { Button } from "@/components/ui/Button";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { ErrorBanner, Loading, SkeletonLines } from "@/components/ui/states";
import type { Household } from "@/lib/db/rows";
import { cookNightOf, cookState } from "@/lib/domain/leftovers";
import { popularity } from "@/lib/domain/method";
import {
  budgetSwapLine, foodsLine, meterNote, newLine, PLAN_COPY, reasonLine, shortLine, toAddLine, type WordsCtx,
} from "@/lib/domain/plan-words";
import { picked } from "@/lib/domain/likes";
import { householdServings } from "@/lib/domain/portions";
import { TASTE_LABEL } from "@/lib/domain/tastes";
import { lastHad, latestAnswer } from "@/lib/domain/verdicts";
import { dinnerDate, type Day } from "@/lib/domain/weeks";
import { barBottom, screenEnd, textAction } from "@/lib/ui";
import { formatMinutes } from "@/lib/week/format";
import { noNewLine } from "@/lib/plan/session";
import { leftoverRowNote } from "@/lib/week/leftover-copy";
import { dayNote } from "@/lib/week/note";
import { useWeekHref } from "@/components/useWeekPick";
import { carry, leafIn } from "@/lib/motion/leaf";
import { useNextWeek, useSayWeek } from "@/components/week/WeekScope";
import { personLabel } from "@/lib/domain/flags";
import { judgedFrom } from "@/lib/plan/inputs";
import { kidsOf, pickedBy } from "@/lib/plan/kids";
import { pickOf, picksIn } from "@/lib/plan/kids-words";
import { PlanNight, type PlanNightProps } from "./PlanNight";
import { usePlanDraft, type Asked, type PlanMeal } from "./usePlanDraft";
import { WhySheet } from "./WhySheet";

type Plan = ReturnType<typeof usePlanDraft>;
type DraftNight = Extract<NonNullable<Plan["session"]>["nights"][number], { kind: "draft" }>;

/** The kid whose pick this dinner is, by name. */
function pickerOf(plan: Plan, mealId: string): string | null {
  const kid = plan.people.find((p) => p.id === pickedBy(plan.picks, mealId));
  return kid ? personLabel(kid, plan.people) : null;
}

/** What a drafted night's words are made from: the reason line on the card and the lists in Why this dinner. */
function wordsCtx(plan: Plan, day: Day, night: DraftNight, pm: PlanMeal): WordsCtx {
  const drafts = (plan.session?.nights ?? []).filter((n) => n.kind === "draft");
  const most = Math.max(...drafts.map((n) => (n.kind === "draft" && n.addsCents !== null ? n.addsCents : -1)));
  return {
    day,
    people: plan.people,
    verdict: latestAnswer(plan.verdicts, night.mealId),
    lastHad: lastHad(plan.dinners, night.mealId, plan.weekStart ? judgedFrom(plan.weekStart, plan.today) : plan.today),
    minutes: pm.facts.totalMinutes,
    loved: night.isNew ? popularity(pm.facts) : null,
    craving: pm.option?.craving ?? null,
    drafted: drafts.length,
    priciest: night.addsCents !== null && night.addsCents === most,
    pickedBy: pickerOf(plan, night.mealId),
  };
}

/** The drafted night on `day` and its meal, while there is one. */
function draftOn(plan: Plan, day: Day): { night: DraftNight; pm: PlanMeal } | null {
  if (plan.session?.findingDays.includes(day)) return null;
  const night = plan.session?.nights.find((n) => n.day === day);
  if (!night || night.kind !== "draft") return null;
  const pm = plan.meals.get(night.mealId);
  return pm ? { night, pm } : null;
}

/** A night's note without the everyday part ("Everyone vegetarian"), as the week's rows leave it out. */
const unusual = (note: string): string =>
  note
    .split(" · ")
    .filter((part) => part !== "Everyone vegetarian" && part !== "Everyone eats this")
    .join(" · ");

/** What one night shows, from the week as it is and the draft. */
function nightProps(plan: Plan, day: Day, onWhy: (day: Day) => void): PlanNightProps {
  const { session, meals, people, slot, weekMeals } = plan;
  const busy = plan.busy.includes(day);
  const tonight = plan.weekStart !== null && dinnerDate(plan.weekStart, day) === plan.today;

  const row = weekMeals.find((w) => w.day === day && w.slot === slot);
  if (row) {
    const pm = meals.get(row.meal_id);
    if (row.leftover_of) {
      const cook = cookNightOf(weekMeals, row);
      const name = pm?.meal.name ?? "";
      const what = cook && pm ? leftoverRowNote(name, cook.day as Day) : name;
      return { kind: "leftovers", day, tonight, mealName: name, photo: pm?.photo ?? null, note: [what, PLAN_COPY.nothingToBuy].filter(Boolean).join(" · "), meal: pm?.meal, people };
    }
    if (!pm) return { kind: "fixed", day, tonight, name: "A dinner", photo: null, note: "" };
    const servings = row.servings_override === null ? null : Number(row.servings_override);
    const double = cookState(row, weekMeals, householdServings(people)).kind === "double";
    const note = [pm.facts.totalMinutes !== null ? formatMinutes(pm.facts.totalMinutes) : null, unusual(dayNote(pm.meal, people, servings, pm.sourceUrl, double))]
      .filter(Boolean)
      .join(" · ");
    return { kind: "fixed", day, tonight, name: pm.meal.name, photo: pm.photo, note, meal: pm.meal, people };
  }

  if (!session) return { kind: "past", day };
  if (session.findingDays.includes(day)) return { kind: "finding", day, busy };
  const night = session.nights.find((n) => n.day === day);
  if (!night) return { kind: "past", day };
  if (night.kind === "open") return { kind: "open", day, busy, why: night.why, slot };

  const pm = meals.get(night.mealId);
  if (!pm) return { kind: "past", day };
  const minutes = pm.facts.totalMinutes;
  const picker = pickerOf(plan, night.mealId);
  // A kid's pick needs no other reason, but someone with nothing to eat is still said.
  const plain = picker !== null && !night.points.some((p) => p.key === "no_swap");
  return {
    kind: "draft",
    day,
    busy,
    name: pm.meal.name,
    photo: pm.photo,
    isNew: night.isNew,
    pick: picker !== null ? pickOf(picker) : null,
    cuisine: pm.option?.taste ? TASTE_LABEL[pm.option.taste] : null,
    reason: plain ? null : reasonLine(night.points, wordsCtx(plan, day, night, pm)),
    note: [unusual(dayNote(pm.meal, people, null, pm.sourceUrl)), minutes !== null ? formatMinutes(minutes) : null, night.isNew ? pm.site : null]
      .filter(Boolean)
      .join(" · "),
    addsCents: night.addsCents,
    pricing: plan.cost.pricing,
    exhausted: night.exhausted === true,
    slot,
    onTryAnother: () => plan.tryAnother(day),
    onWhy: () => onWhy(day),
  };
}

/** "with these two": the total counts the drafted dinners, which are not on the week yet. */
const withThese = (n: number): string => ` with ${n === 1 ? "this one" : `these ${["two", "three", "four", "five", "six", "seven"][n - 2] ?? n}`}`;

/** Your week: a draft of the open nights, nothing saved until "Use this week". */
export function PlanScreen({
  household,
  asked,
  onChangeAnswers,
}: {
  household: Household;
  /** The answers just given; null for a draft kept from earlier today. */
  asked: Asked | null;
  /** Back to the questions; null when there is no night to ask about. */
  onChangeAnswers: (() => void) | null;
}) {
  const plan = usePlanDraft(household, asked);
  const weekHref = useWeekHref();
  const nextWeek = useNextWeek();
  const sayWeek = useSayWeek();
  const { cartChains } = useStoreSetup();
  const { state, session, cost } = plan;
  const drafted = session ? session.nights.filter((n) => n.kind === "draft").length : 0;
  const swapLine = session ? budgetSwapLine(session.budgetSwapped) : null;
  const [whyDay, setWhyDay] = useState<Day | null>(null);
  const why = whyDay ? draftOn(plan, whyDay) : null;
  const showBar = state === "ready" && session !== null;
  // After a try that failed: what went in (above the bar) and the error (in it). R1, R4.
  const { summary: partial, error: saveLine } = plan.saveNotice;
  const useNote = plan.offline ? PLAN_COPY.offlineUse : session?.newState === "finding" ? PLAN_COPY.finding : drafted === 0 ? PLAN_COPY.nothingToAdd : null;
  // Said once the draft has settled: a food can look unused while its new recipe is still being found.
  const uses = drafted > 0 && session?.newState !== "finding" ? foodsLine(plan.foodUse) : null;
  const pickers = (session?.nights ?? []).flatMap((n) => (n.kind === "draft" ? (pickerOf(plan, n.mealId) ?? []) : []));
  const kidsLine = picksIn(pickers, kidsOf(plan.people).length);
  // What their picks came to, once it has settled.
  const found = (session?.nights ?? []).flatMap((n) => (n.kind === "draft" && n.isNew ? [plan.meals.get(n.mealId)?.option?.taste ?? null] : []));
  const fromPicks = picked(plan.likes) && session?.newState !== "finding" ? newLine(found) : null;
  const under = [fromPicks, uses].filter(Boolean).join(" ");
  // The nights this is about come first; what is already on the week follows, and a night gone by with nothing is left out.
  const nights = plan.days.map((d) => nightProps(plan, d, setWhyDay));
  const newNights = nights.filter((n) => n.kind === "draft" || n.kind === "open" || n.kind === "finding");
  const planned = nights.filter((n) => n.kind === "fixed" || n.kind === "leftovers");

  // A night that gets a dinner leafs through the others' photos until it stops on its own; so does a Swap. A draft kept
  // from earlier today is simply there.
  const drafts = newNights.flatMap((n) => (n.kind === "draft" ? [{ day: n.day, name: n.name, photo: n.photo }] : []));
  const leafed = useRef<Map<string, { name: string; photo: string | null }> | null>(null);
  const draftKey = drafts.map((n) => `${n.day}:${n.name}`).join("|");
  useLayoutEffect(() => {
    if (state !== "ready" || !session) return;
    const before = leafed.current;
    leafed.current = new Map(drafts.map((n) => [n.day, n]));
    if (!before && session.restored) return;
    const fresh = drafts.filter((n) => before?.get(n.day)?.name !== n.name);
    if (fresh.length > 0) leafIn(fresh.map((n) => ({ day: n.day, photo: n.photo, was: before?.get(n.day)?.photo ?? null })), drafts.map((n) => n.photo));
    // Only a night whose dinner changed leafs; a re-signed photo link does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, draftKey]);

  return (
    <div className="flex flex-1 flex-col">
      <ScreenHeader
        title={nextWeek ? "Next week" : PLAN_COPY.draftTitle}
        back={{ href: weekHref("/week"), label: "Close", icon: "close" }}
        below={
          state === "ready" || state === "loading" ? (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 pt-1">
                {kidsLine && <p className="text-small font-semibold text-ink">{kidsLine}</p>}
                {under && <p className="text-small font-semibold text-ink">{under}</p>}
                <p className="text-small text-ink-soft">
                  {session?.restored && `${PLAN_COPY.restored} `}
                  {PLAN_COPY.notSavedYet}
                </p>
              </div>
              {onChangeAnswers && (
                <button type="button" onClick={onChangeAnswers} className={`${textAction} -mt-1 shrink-0`}>
                  {PLAN_COPY.changeAnswers}
                </button>
              )}
            </div>
          ) : undefined
        }
      />

      <div className={`bk-gutter flex flex-col gap-4 pt-2 ${showBar ? "pb-8" : screenEnd}`}>
        {state === "error" && <ErrorBanner message={sayWeek(PLAN_COPY.loadFailed)} actionLabel="Try again" onAction={plan.retry} />}
        {state === "offline" && <ErrorBanner message={PLAN_COPY.offlineOpen} actionLabel="Try again" onAction={plan.retry} />}

        {state === "loading" && (
          <div className="flex flex-col gap-2">
            {plan.days.map((d) => (
              <div key={d} className="border-b border-line py-4">
                <SkeletonLines lines={2} size="small" />
              </div>
            ))}
            <Loading label="Working out your week" />
          </div>
        )}

        {state === "ready" && session && (
          <>
            {newNights.length > 0 && (
              <ol aria-label="New dinners" className="wide:grid wide:grid-cols-2 wide:gap-x-12">
                {newNights.map((n) => (
                  <PlanNight key={n.day} {...n} />
                ))}
              </ol>
            )}

            {plan.unfilled > 0 && !plan.offline && (
              <ErrorBanner
                message={drafted === 0 ? PLAN_COPY.noneFound : PLAN_COPY.someFound}
                actionLabel={PLAN_COPY.lookAgain}
                onAction={plan.lookAgain}
              />
            )}

            {plan.unfilled === 0 && plan.savedInstead > 0 && !plan.offline && (
              <div role="status" className="flex flex-col items-start">
                <p className="text-small text-ink-soft">{found.length === 0 ? PLAN_COPY.noNew : shortLine(found.length, plan.savedInstead)}</p>
                <button type="button" onClick={plan.lookAgain} className={textAction}>
                  {PLAN_COPY.lookAgain}
                </button>
              </div>
            )}

            <div className="flex flex-col gap-1">
              {drafted > 0 && (plan.savedInstead === 0 || plan.offline) && noNewLine(session) && <p className="text-small text-ink-soft">{PLAN_COPY.noNew}</p>}
              {meterNote({ drafted: 0, exact: cost.exact, pricing: cost.pricing, unpriced: cost.unpriced, storeName: krogerStore(household.kroger_location_name, cartChains).name }).map((line) => (
                <p key={line} className="text-small text-ink-soft">
                  {line}
                </p>
              ))}
              <p role="status" data-testid="plan-budget-swap" className="text-small text-ink">
                {swapLine ?? ""}
              </p>
            </div>

            {planned.length > 0 && (
              <section aria-labelledby="plan-already">
                <h2 id="plan-already" className="font-display text-title text-ink">
                  {PLAN_COPY.alreadyPlanned}
                </h2>
                <ol className="wide:grid wide:grid-cols-2 wide:gap-x-12">
                  {planned.map((n) => (
                    <PlanNight key={n.day} {...n} />
                  ))}
                </ol>
              </section>
            )}

            {/* What a save that failed part way did put on the week. The live region stays mounted, so the words put
                into it are read out; it sits above the bar, which at 360 px has no room for it beside the error. */}
            <div role="status" data-testid="plan-added-so-far">
              {partial && (
                <p className="rounded-md bg-sunk p-3 text-small text-ink">
                  <strong className="font-bold">{partial.strong}</strong>
                  {partial.rest ? ` ${partial.rest}` : ""}
                </p>
              )}
            </div>
          </>
        )}
      </div>

      {showBar && (
        <>
          <div className="mt-auto" />
          <div className={barBottom}>
            <div className="flex flex-col gap-2 pt-1 pb-2 wide:grid wide:grid-cols-[minmax(0,1fr)_20rem] wide:items-center wide:gap-x-6">
              {saveLine && <div className="wide:col-span-2"><ErrorBanner message={saveLine} /></div>}
              <BudgetSentence
                totalCents={cost.cents}
                targetCents={household.budget_cents}
                cushionCents={household.cushion_cents}
                exact={cost.exact}
                tail={drafted > 0 ? withThese(drafted) : undefined}
                extraNote={safewayNote(cost.safeway)}
                totalTestId="plan-total"
              />
              <Button
                variant="main"
                className="disabled:opacity-45"
                disabled={!plan.canUse || plan.offline || drafted === 0}
                busy={plan.saving}
                busyLabel="Adding…"
                aria-describedby="plan-use-note"
                onClick={() => {
                  carry(drafts.map((n) => n.day));
                  void plan.use();
                }}
              >
                {nextWeek ? "Use this plan" : "Use this week"}
              </Button>
              <p id="plan-use-note" className={useNote ? "text-center text-small text-ink-soft wide:col-start-2" : "sr-only"}>
                {useNote ?? toAddLine(drafted)}
              </p>
            </div>
          </div>
        </>
      )}

      {whyDay && why && (
        <WhySheet
          day={whyDay}
          night={why.night}
          meal={why.pm}
          people={plan.people}
          ctx={wordsCtx(plan, whyDay, why.night, why.pm)}
          onTryAnother={() => plan.tryAnother(whyDay)}
          onLeaveOpen={() => plan.leaveOpen(whyDay)}
          onClose={() => setWhyDay(null)}
        />
      )}
    </div>
  );
}

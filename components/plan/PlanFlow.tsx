"use client";

// Plan my week, from the three questions to the draft. The step is in the address, so the phone's own back gesture goes
// to the question before; the answers live here until the week is planned, then with the draft on this phone.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import type { Household } from "@/lib/db/rows";
import { useWeekHref, useWeekPick } from "@/components/useWeekPick";
import { todayIn } from "@/lib/domain/weeks";
import { NO_ANSWERS, type AnswersDraft } from "@/lib/plan/answers";
import { clearStored, loadStored, readNewCount, writeNewCount } from "@/lib/plan/draft-store";
import { Loading } from "@/components/ui/states";
import { weekStartOf } from "@/lib/week/pick";
import { PlanQuestions, QUESTIONS, type Question } from "./PlanQuestions";
import { PlanScreen } from "./PlanScreen";
import type { Asked } from "./usePlanDraft";

/** photo: the fridge photo, open over the first question. */
type Step = Question | "photo" | "plan";
const STEPS: readonly Step[] = [...QUESTIONS, "photo", "plan"];
const stepHref = (s: Step): string => `/week/plan?step=${s}`;

const never = () => () => undefined;

/** The draft and the count are kept on the phone, so nothing is decided before the phone has the page. */
export function PlanFlow({ household }: { household: Household }) {
  const onPhone = useSyncExternalStore(never, () => true, () => false);
  return onPhone ? <Flow household={household} /> : <Loading label="Opening Plan my week" />;
}

function Flow({ household }: { household: Household }) {
  const pick = useWeekPick();
  const weekHref = useWeekHref();
  const weekStart = () => weekStartOf(pick, household);
  // A draft from earlier today opens as it was left; one with no dinner on it is not worth going back to.
  const [kept] = useState(() => {
    const d = loadStored(household.id, weekStart(), todayIn(household.time_zone));
    return d && d.nights.some((n) => n.kind === "draft") ? d : null;
  });
  const [answers, setAnswers] = useState<AnswersDraft>(kept?.answers ?? NO_ANSWERS);
  const [newCount, setNewCount] = useState(() => readNewCount());
  const [asked, setAsked] = useState<{ no: number; it: Asked } | null>(null);

  const param = useSearchParams().get("step");
  const wanted: Step = STEPS.find((s) => s === param) ?? (kept ? "plan" : "foods");
  const step: Step = wanted === "plan" && !asked && !kept ? "foods" : wanted;

  // The steps on the way here, so Back leaves by the same door: a step opened from a link has none behind it.
  const trail = useRef<Step[]>([]);
  useEffect(() => {
    const t = trail.current;
    if (t[t.length - 1] === step) return;
    if (t[t.length - 2] === step) t.pop();
    else t.push(step);
  }, [step]);
  const go = (to: Step) => window.history.pushState(null, "", weekHref(stepHref(to)));
  const back = (to: Step) => {
    if (trail.current[trail.current.length - 2] === to) window.history.back();
    else window.history.replaceState(null, "", weekHref(stepHref(to)));
  };

  if (step === "plan") {
    return <PlanScreen key={asked?.no ?? 0} household={household} asked={asked?.it ?? null} onChangeAnswers={() => go("foods")} />;
  }
  return (
    <PlanQuestions
      household={household}
      question={step === "photo" ? "foods" : step}
      photo={step === "photo"}
      answers={answers}
      onAnswers={setAnswers}
      newCount={newCount}
      onNewCount={setNewCount}
      onGo={go}
      onPhoto={() => go("photo")}
      onBack={back}
      onDone={(it) => {
        // New answers make a new draft: the one kept from before goes.
        clearStored(household.id, weekStart());
        writeNewCount(newCount);
        setAsked((a) => ({ no: (a?.no ?? 0) + 1, it }));
        go("plan");
      }}
    />
  );
}

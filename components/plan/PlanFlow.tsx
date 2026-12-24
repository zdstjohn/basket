"use client";

// Plan my week, from the questions to the draft. The step is in the address, so the phone's own back gesture goes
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
import type { FreshEntry } from "@/lib/plan/session";
import { PlanScreen } from "./PlanScreen";
import type { Asked } from "./usePlanDraft";

/** photo: the fridge photo, open over the first question. */
type Step = Question | "photo" | "plan";
/** Where the phone is: a kid's turn is a place of its own, over the kids' question. */
type Place = Step | "turn";
const STEPS: readonly Step[] = [...QUESTIONS, "photo", "plan"];
const stepHref = (s: Step): string => `/week/plan?step=${s}`;
const turnHref = (personId: string): string => `${stepHref("kids")}&kid=${personId}`;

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

  // New recipes found for the kids to pick from: the draft starts with them.
  const [fresh, setFresh] = useState<FreshEntry[]>(kept?.fresh ?? []);

  const params = useSearchParams();
  const param = params.get("step");
  const wanted: Step = STEPS.find((s) => s === param) ?? (kept ? "plan" : "foods");
  const step: Step = wanted === "plan" && !asked && !kept ? "foods" : wanted;

  const kid = step === "kids" ? params.get("kid") : null;
  const place: Place = kid ? "turn" : step;

  // The steps on the way here, so Back leaves by the same door: a step opened from a link has none behind it.
  const trail = useRef<Place[]>([]);
  useEffect(() => {
    const t = trail.current;
    if (t[t.length - 1] === place) return;
    if (t[t.length - 2] === place) t.pop();
    else t.push(place);
  }, [place]);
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
      kid={kid}
      onTurn={(id) => {
        // One kid after another is one step back to the question, not one for each.
        const how = kid ? "replaceState" : "pushState";
        window.history[how](null, "", weekHref(turnHref(id)));
      }}
      fresh={fresh}
      onFresh={(f) => setFresh((held) => (held.some((h) => h.option.url === f.option.url) ? held : [...held, f]))}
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

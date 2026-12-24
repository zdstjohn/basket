import { useState, type ReactElement, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { CardSheet } from "@/components/cards/CardSheet";
import { Button, IconButton } from "@/components/ui/Button";
import { Photo } from "@/components/ui/Photo";
import { COOK_COPY, cookFactor, notesFor, stepLines, usedInSeveralSteps, type CookLine } from "@/lib/cook/lines";
import type { CookSnapshot } from "@/lib/cook/store";
import { clock } from "@/lib/cook/timers";
import { clockAt, spanWords, watchedTimes, type TimelineRow } from "@/lib/cook/together";
import { BEHIND, type NowPlan } from "@/lib/cook/together-now";
import type { TogetherPlace } from "@/lib/cook/together-store";
import { householdServings } from "@/lib/domain/portions";
import { photoVerdict } from "@/lib/photos/verdict";
import { barBottom, cookAction, cookBack, photoButton, photoTop, screenTop, textAction } from "@/lib/ui";
import { IngredientList } from "../IngredientList";
import { NoteBoxes } from "../NoteBoxes";
import { TimerButton, TIMERS_RING_WHILE_OPEN } from "../TimerButton";
import type { Timers } from "../useTimers";
import { Gantt } from "./Gantt";

export interface Cooking {
  key: string;
  name: string;
  /** "In the oven until 5:55" */
  doing: string;
  /** Left on its timer, or null when it has none. */
  seconds: number | null;
}

function TopWords({ onPhoto, label, onClick }: { onPhoto: boolean; label: string; onClick: () => void }): ReactElement {
  return onPhoto ? (
    <button type="button" onClick={onClick} className={`${photoButton} w-auto! px-4 text-body font-semibold`}>
      {label}
    </button>
  ) : (
    <Button variant="ghost" className="shrink-0 max-[389px]:px-3!" onClick={onClick}>
      {label}
    </Button>
  );
}

/** One step of the dinner, whichever dish it belongs to, with what the other dishes are doing. */
export function TogetherStep({
  snaps,
  lines,
  plan,
  rows,
  place,
  total,
  now,
  zone,
  wide,
  timers,
  cooking,
  alarm,
  line,
  onStop,
  onTimeline,
  onBack,
  onNext,
  onDone,
}: {
  snaps: CookSnapshot[];
  lines: CookLine[][];
  plan: NowPlan;
  rows: TimelineRow[];
  place: TogetherPlace;
  /** How many steps the whole dinner has. */
  total: number;
  now: number;
  zone: string;
  wide: boolean;
  timers: Timers;
  cooking: Cooking[];
  alarm: ReactNode;
  line: ReactNode;
  onStop: () => void;
  onTimeline: () => void;
  onBack: () => void;
  onNext: () => void;
  onDone: () => void;
}): ReactElement {
  const task = plan.current;
  const snap = snaps[task?.dish ?? 0];
  const [noPhoto, setNoPhoto] = useState(false);
  const [card, setCard] = useState(false);
  const photo = !noPhoto && snap.photo && photoVerdict("hero", snap.photo.width) === "ok" ? snap.photo : null;
  const picture = (className: string) =>
    photo && (
      <Photo
        src={photo.src}
        name={snap.meal.name}
        crop="hero"
        preview={photo.preview}
        width={photo.width}
        priority
        hint={false}
        onDemote={() => setNoPhoto(true)}
        onFallback={() => setNoPhoto(true)}
        className={className}
      />
    );
  const onPhoto = !!photo && !wide;
  const steps = snap.steps ?? [];
  const at = task && task.stepIndex !== null ? { steps, index: task.stepIndex } : null;
  const mine = lines[task?.dish ?? 0];
  const named = task ? (at ? stepLines(task.text, mine, at) : mine) : [];
  const scaled = cookFactor(snap.servingsOverride ?? householdServings(snap.people), snap.meal.baseServings) !== 1;
  const behind = plan.dinner - place.target;
  const after = plan.tasks[1];

  const ingredients = named.length > 0 && (
    <section className="flex flex-col gap-2">
      <h2 className="font-display text-title text-ink">{scaled ? COOK_COPY.stepLinesScaled : COOK_COPY.stepLines}</h2>
      <IngredientList lines={named} inAll={at ? usedInSeveralSteps(steps, mine) : undefined} />
    </section>
  );
  const others = (
    <div className="flex flex-col gap-4">
      {cooking.length > 0 && (
        <section aria-label="Also cooking" data-testid="also-cooking">
          <h2 className="font-display text-title text-ink">{task ? "Also cooking" : "Still cooking"}</h2>
          <ul className="divide-y divide-line border-b border-line">
            {cooking.map((c) => (
              <li key={c.key} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0">
                  <span className="block break-words text-small font-semibold text-ink">{c.name}</span>
                  <span className="block text-small text-ink-soft">{c.doing}</span>
                </span>
                {c.seconds !== null && <span className="shrink-0 font-display text-title text-ink tabular-nums">{clock(c.seconds)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {after && (
        <div data-testid="next-up" className="text-small">
          <p className="font-semibold text-ink">Next, at {clockAt(after.start, zone)}</p>
          <p className="break-words text-ink-soft">
            {after.title}
            {after.dish !== task?.dish && ` (${snaps[after.dish].meal.name})`}
          </p>
        </div>
      )}
    </div>
  );

  return (
    <>
      <header className={`sticky top-0 z-10 ${onPhoto ? "h-0" : "bg-ground"}`}>
        <div className={`bk-gutter flex items-center justify-between gap-2 pb-2 ${onPhoto ? photoTop : screenTop}`}>
          <IconButton onPhoto={onPhoto} size={onPhoto ? 22 : 24} icon={ChevronLeft} label="Stop cooking" onClick={onStop} className={onPhoto ? "" : "-ml-2.5"} />
          <div className="flex gap-2">
            {/* The card of the dish this step belongs to. */}
            {snap.card && <TopWords onPhoto={onPhoto} label="See the card" onClick={() => setCard(true)} />}
            <TopWords onPhoto={onPhoto} label="Timeline" onClick={onTimeline} />
          </div>
        </div>
        {alarm && <div className="bk-gutter pb-2">{alarm}</div>}
      </header>
      {!wide && picture("aspect-auto! h-[24svh] min-h-40 w-full shrink-0")}
      <div className="flex flex-1 flex-col wide:flex-row">
        {wide && (
          <aside aria-label="Ingredients" className="w-[28%] shrink-0 border-r border-line bk-gutter pb-6">
            <div className="flex flex-col gap-4">
              {picture("rounded-md aspect-[16/10]!")}
              {ingredients}
            </div>
          </aside>
        )}
        <div className="bk-gutter flex min-w-0 flex-1 flex-col gap-4 pt-4 pb-6">
          {task ? (
            <>
              <div className="flex items-center gap-[var(--bk-photo-gap)]">
                <span className="font-display text-numeral text-accent">{clockAt(task.start, zone)}</span>
                <h1 className="min-w-0 text-body font-normal text-ink-soft">
                  Step {place.done.length + 1} of {total}
                  <span className="block break-words">{snap.meal.name}</span>
                </h1>
              </div>
              {task.start - now >= 2 && (
                <p role="status" data-testid="free-until" className="rounded-md bg-surface p-3 text-small text-ink">
                  <strong className="font-semibold">You’re free until {clockAt(task.start, zone)}.</strong> This is what comes next.
                </p>
              )}
              <p data-testid="cook-step" className="font-display text-step text-pretty text-ink wide:text-display">
                {task.text}
              </p>
              {watchedTimes(task.text).map((t) => (
                <TimerButton key={t.at} mealId={snap.mealId} mealName={snap.meal.name} step={task.text} index={task.stepIndex ?? 0} found={t} timers={timers} />
              ))}
              {task.alone > 0 && <p className="text-small text-ink-soft">Next step starts a timer for {spanWords(task.alone)}. {TIMERS_RING_WHILE_OPEN}</p>}
              <NoteBoxes notes={notesFor(at, snap.meal, snap.people, mine)} />
            </>
          ) : (
            <div>
              <h1 className="font-display text-question text-ink wide:text-display">{cooking.length > 0 ? "Nothing left to do but wait" : "Dinner’s ready"}</h1>
              <p className="mt-1 text-body text-ink-soft">
                {cooking.length > 0 ? `Everything is ready at ${clockAt(plan.dinner, zone)}.` : `${snaps.length} dishes, all done.`}
              </p>
            </div>
          )}
          {task && behind >= BEHIND && (
            <p role="status" data-testid="behind" className="flex flex-wrap items-center justify-between gap-x-3 text-small text-ink">
              <span>
                <strong className="font-semibold">Dinner at {clockAt(plan.dinner, zone)}.</strong> Running {behind < 60 ? `${behind} minutes` : spanWords(behind)} behind.
              </span>
              <button type="button" className={textAction} onClick={onTimeline}>
                See what moved
              </button>
            </p>
          )}
          {!wide && others}
          {!wide && ingredients}
        </div>
        {wide && <div className="w-[26%] shrink-0 bk-gutter pt-4 pb-6">{others}</div>}
      </div>
      {wide && (
        <div className="bk-gutter border-t border-line pt-3 pb-4">
          <Gantt rows={rows} snaps={snaps} dinner={plan.dinner} zone={zone} now={now} />
        </div>
      )}
      <div className={barBottom}>
        {line}
        <div className="flex gap-2 wide:justify-end">
          <button type="button" aria-label="Back one step" className={cookBack} onClick={onBack}>
            Back
          </button>
          <button type="button" className={`${cookAction} flex-1 wide:max-w-80`} onClick={task ? onNext : onDone}>
            {task ? "Next step" : "Done cooking"}
          </button>
        </div>
      </div>
      {card && snap.card && <CardSheet paths={snap.card.paths} from={snap.card.from} onClose={() => setCard(false)} />}
    </>
  );
}

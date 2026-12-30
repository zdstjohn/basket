import type { ReactElement, ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { AllergyBox } from "@/components/flags/AllergyBox";
import { IconButton } from "@/components/ui/Button";
import { Photo } from "@/components/ui/Photo";
import { notesFor, type CookLine } from "@/lib/cook/lines";
import type { CookSnapshot } from "@/lib/cook/store";
import { clockAt, ovenNote, spanWords, type TimelineRow } from "@/lib/cook/together";
import { BEHIND, type NowPlan } from "@/lib/cook/together-now";
import type { TogetherPlace } from "@/lib/cook/together-store";
import { mealFlags } from "@/lib/domain/flags";
import { andList, midSentence } from "@/lib/domain/sides";
import { barBottom, cookAction, screenTop, textAction } from "@/lib/ui";
import { ReadyList } from "../GetReady";
import { NoteBoxes } from "../NoteBoxes";
import { Gantt } from "./Gantt";
import { Lanes } from "./Lanes";

/** "Running 8 minutes behind": said once here, with what it means. */
export function Behind({ minutes }: { minutes: number }): ReactElement | null {
  if (minutes < BEHIND) return null;
  return (
    <div role="status" data-testid="behind" className="rounded-md bg-surface p-3 text-small">
      <p className="font-semibold text-ink">Running {minutes < 60 ? `${minutes} minutes` : spanWords(minutes)} behind</p>
      <p className="text-ink-soft">The rest moved, so it still finishes together.</p>
    </div>
  );
}

/** The whole dinner on one clock: what to do when, and what to have out first. */
export function TimelineView({
  snaps,
  lines,
  plan,
  rows,
  place,
  now,
  zone,
  wide,
  alarm,
  screenOn,
  line,
  onBack,
  onChange,
  onGo,
}: {
  snaps: CookSnapshot[];
  lines: CookLine[][];
  plan: NowPlan;
  rows: TimelineRow[];
  place: TogetherPlace;
  now: number;
  zone: string;
  wide: boolean;
  /** A finished timer. */
  alarm: ReactNode;
  screenOn: "on" | "cant";
  line: ReactNode;
  onBack: () => void;
  onChange: () => void;
  onGo: () => void;
}): ReactElement {
  const names = snaps.map((s) => s.meal.name);
  const first = plan.tasks[0]?.start ?? now;
  const oven = ovenNote(plan.tasks, names);
  const free = rows.filter((r) => r.kind === "free");
  const flagged = snaps.map((s) => (s.people.length === 0 ? [] : mealFlags(s.meal, s.people)));
  const pictured = snaps.flatMap((s) => (s.photo ? [{ id: s.mealId, name: s.meal.name, photo: s.photo }] : []));
  return (
    <div className="flex flex-1 flex-col" data-testid="timeline">
      {wide && pictured.length > 0 && (
        <div data-split-narrow="" className="fixed inset-y-0 left-0 flex w-[30vw] flex-col gap-6 overflow-y-auto border-r border-line bg-ground pb-12">
          {pictured.map((p) => (
            <figure key={p.id}>
              <Photo src={p.photo.src} name={p.name} crop="tile" preview={p.photo.preview} width={p.photo.width} hint={false} priority className="aspect-[3/2]!" />
              <figcaption className="px-6 pt-3 break-words font-display text-title text-ink">{p.name}</figcaption>
            </figure>
          ))}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`sticky top-0 z-10 bg-ground ${screenTop}`}>
          <div className="bk-gutter flex items-center justify-between gap-2 py-1">
            <IconButton icon={ChevronLeft} size={24} label={place.started ? "Back to cooking" : "Stop cooking"} onClick={onBack} className="-ml-2.5" />
            {plan.tasks.length > 0 && (
              <button type="button" className={textAction} onClick={onChange}>
                Change time
              </button>
            )}
          </div>
          {alarm && <div className="bk-gutter pb-2">{alarm}</div>}
        </header>
        <div className="bk-gutter flex flex-1 flex-col gap-4 pb-6">
          <div>
            <h1 className="font-display text-question text-ink wide:text-display">Dinner at {clockAt(plan.dinner, zone)}</h1>
            <p className="mt-1 break-words text-small text-ink-soft">
              {andList(names.map((n, i) => (i === 0 ? n : midSentence(n))))}.{!place.started && (first <= now ? " Start now." : ` Start by ${clockAt(first, zone)}.`)}
            </p>
          </div>
          {place.started ? (
            <Behind minutes={plan.dinner - place.target} />
          ) : (
            plan.dinner > place.target && (
              <p role="status" className="rounded-md bg-surface p-3 text-small text-ink">
                {clockAt(place.target, zone)} is too soon for all of this. {clockAt(plan.dinner, zone)} is the earliest it can be ready together.
              </p>
            )
          )}
          {snaps.map(
            (s, d) =>
              flagged[d].some((f) => f.kind === "allergy") && (
                <div key={s.mealId}>
                  <p className="mb-1 text-small font-semibold text-ink">{s.meal.name}</p>
                  <AllergyBox flags={flagged[d]} people={s.people} className="" />
                </div>
              ),
          )}
          {wide ? (
            <>
              <Gantt rows={rows} snaps={snaps} dinner={plan.dinner} zone={zone} now={place.started ? now : null} />
              <div aria-hidden="true" className="flex gap-6 text-small text-ink-soft">
                <span className="flex items-center gap-2">
                  <span className="h-3 w-6 rounded-sm bg-accent" />
                  You’re busy
                </span>
                <span className="flex items-center gap-2">
                  <span className="h-3 w-6 rounded-sm border border-accent bg-surface" />
                  Cooks on its own
                </span>
              </div>
            </>
          ) : (
            <Lanes rows={rows} snaps={snaps} dinner={plan.dinner} zone={zone} />
          )}
          <section className="flex flex-col gap-1 text-small text-ink">
            <h2 className="font-display text-title text-ink">Good to know</h2>
            {wide &&
              free.map((r) => (
                <p key={r.start}>
                  You’re free from {clockAt(r.start, zone)} to {clockAt(r.start + r.minutes, zone)}.
                </p>
              ))}
            {oven && <p>{oven}</p>}
            <p className="text-ink-soft">Cooking times come from the recipes. Chopping and prep times are estimates, and the plan moves if you need longer.</p>
            <p className="text-ink-soft">
              {screenOn === "on" ? "The screen stays on while you cook." : "This phone may dim the screen while you cook. Tap it now and then to keep it awake."}
            </p>
          </section>
          <div className="flex flex-col gap-6 wide:grid wide:grid-cols-2">
            {snaps.map((s, d) => (
              <section key={s.mealId} aria-label={s.meal.name} className="flex flex-col gap-2">
                <ReadyList snap={s} lines={lines[d]} title={s.meal.name} />
                <NoteBoxes notes={notesFor(null, s.meal, s.people, lines[d])} />
              </section>
            ))}
          </div>
        </div>
        <div className={`${barBottom} wide:flex wide:justify-end`}>
          {line}
          <button type="button" className={`${cookAction} wide:w-auto! wide:min-w-80`} onClick={onGo}>
            {place.started ? "Keep cooking" : "Start cooking"}
          </button>
        </div>
      </div>
    </div>
  );
}

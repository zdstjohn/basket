import type { ReactElement } from "react";
import { clockAt, doingWords, spanWords, taskDetail, type PlannedTask, type TimelineRow } from "@/lib/cook/together";
import type { CookSnapshot } from "@/lib/cook/store";

/** About how wide the chart is on the smallest laptop, for deciding which words fit in a block. */
const CHART_PX = 520;
const LETTER_PX = 7.5;

const endOf = (t: PlannedTask): number => t.until ?? t.start + t.hands;

function ticksOf(from: number, to: number, zone: string): number[] {
  const span = to - from;
  const every = span <= 100 ? 15 : span <= 200 ? 30 : span <= 420 ? 60 : 120;
  const minute = (t: number) => Number(clockAt(t, zone).split(":")[1]);
  const near = span * 0.09;
  const out = [from];
  for (let t = from + 1; t < to; t++) {
    if (minute(t) % Math.min(every, 60) !== 0 || t - (out.at(-1) as number) < near || to - t < near) continue;
    if (out.length > 1 && t - (out.at(-1) as number) < every) continue;
    out.push(t);
  }
  return [...out, to];
}

/** The laptop's timeline: a row for each dish, filled while you are busy with it, outlined while it cooks on its own. */
export function Gantt({
  rows,
  snaps,
  dinner,
  zone,
  now = null,
}: {
  rows: TimelineRow[];
  snaps: CookSnapshot[];
  dinner: number;
  zone: string;
  /** A line at this minute, while cooking. */
  now?: number | null;
}): ReactElement {
  const tasks = rows.flatMap((r) => (r.task ? [{ ...r.task, done: r.done }] : []));
  const from = Math.min(dinner - 1, ...tasks.map((t) => t.start));
  const to = Math.max(dinner, ...tasks.map((t) => endOf(t) + t.alone));
  const pct = (m: number) => `${((m - from) / (to - from)) * 100}%`;
  const fit = (minutes: number, ...words: string[]) => words.find((w) => w.length * LETTER_PX + 12 <= (minutes / (to - from)) * CHART_PX) ?? "";
  return (
    <div data-testid="gantt">
      <ol className="sr-only [&>li]:h-px [&>li]:overflow-hidden">
        {tasks.map((t) => (
          <li key={`${t.dish}:${t.index}`}>
            {t.done ? "Done. " : `${clockAt(t.start, zone)}. `}
            {t.title}. {taskDetail(t, snaps[t.dish].meal.name)}
          </li>
        ))}
        <li>{clockAt(dinner, zone)}. Dinner</li>
      </ol>
      <div aria-hidden="true" className="relative">
        <div className="flex h-6">
          <span className="w-40 shrink-0" />
          <div className="relative flex-1">
            {ticksOf(from, to, zone).map((t, i, all) => (
              <span
                key={t}
                className={`absolute text-small text-ink-soft ${i === 0 ? "" : i === all.length - 1 ? "-translate-x-full" : "-translate-x-1/2"}`}
                style={{ left: pct(t) }}
              >
                {clockAt(t, zone)}
              </span>
            ))}
          </div>
        </div>
        {snaps.map((s, d) => (
          <div key={s.mealId} className="flex min-h-11 items-center border-b border-line py-2">
            <span className="w-40 shrink-0 break-words pr-3 text-small font-semibold text-ink">{s.meal.name}</span>
            <span className="relative h-7 min-w-0 flex-1">
              {tasks
                .filter((t) => t.dish === d)
                .map((t) => (
                  <span key={t.index}>
                    <span
                      className="absolute inset-y-0 flex items-center justify-center overflow-hidden whitespace-nowrap rounded-sm border border-ground bg-accent text-small text-on-accent"
                      style={{ left: pct(t.start), width: pct(from + endOf(t) - t.start) }}
                    >
                      {fit(endOf(t) - t.start, t.title, t.title.split(/[\s,]/)[0])}
                    </span>
                    {t.alone > 0 && (
                      <span
                        className="absolute inset-y-0 flex items-center justify-center overflow-hidden whitespace-nowrap rounded-sm border border-accent bg-surface text-small text-ink"
                        style={{ left: pct(endOf(t)), width: pct(from + t.alone) }}
                      >
                        {fit(t.alone, `${doingWords(t)}, ${spanWords(t.alone)}`, doingWords(t), spanWords(t.alone))}
                      </span>
                    )}
                  </span>
                ))}
            </span>
          </div>
        ))}
        {now !== null && now >= from && now <= to && (
          <div className="absolute inset-y-0 right-0 left-40">
            <span className="absolute top-6 bottom-0 w-0.5 bg-ink" style={{ left: pct(now) }} />
          </div>
        )}
      </div>
    </div>
  );
}

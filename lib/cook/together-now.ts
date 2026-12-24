import { planFrom, type DoneTask, type Plan, type PlannedTask, type Task } from '@/lib/cook/together';
import type { TogetherPlace } from '@/lib/cook/together-store';

// Pure: the plan as it stands this minute, with the step in the cook's hands kept still.

type Wait = (t: Task) => number | null;

/** The next thing to do, and when it begins: now, or later when nothing needs the cook yet. */
export function nextStep(o: { dishes: Task[][]; done: DoneTask[]; target: number; now: number; readyAt?: Wait }): TogetherPlace['current'] {
  const first = planFrom(o).tasks[0];
  return first ? { dish: first.dish, index: first.index, from: Math.max(first.start, o.now) } : null;
}

export interface NowPlan extends Plan {
  /** The step on screen, then everything after it. */
  tasks: PlannedTask[];
  current: PlannedTask | null;
}

/**
 * The step on screen takes the time it takes: when it runs past its minutes the rest moves, and until then nothing does.
 * Without that, a plan made again each minute would push dinner back a minute for every minute of work.
 */
export function planNow(o: { dishes: Task[][]; place: Pick<TogetherPlace, 'target' | 'done' | 'current'>; now: number; readyAt?: Wait }): NowPlan {
  const { dishes, place, now, readyAt } = o;
  const c = place.current;
  const task = c ? dishes[c.dish]?.[c.index] : undefined;
  if (!c || !task) return { ...planFrom({ dishes, done: place.done, target: place.target, now, readyAt }), current: null };
  const at = Math.max(now, c.from + task.hands);
  const rest = planFrom({
    dishes,
    done: [...place.done, { dish: c.dish, index: c.index, at }],
    target: place.target,
    now: at,
    readyAt: (t) => (t === task ? null : (readyAt?.(t) ?? null)),
  });
  const current = { ...task, start: c.from, until: at };
  return { tasks: [current, ...rest.tasks], dinner: rest.dinner, current };
}

/** How far behind is worth saying. */
export const BEHIND = 3;

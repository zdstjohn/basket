import { findTimes, timerName, type FoundTime } from '@/lib/cook/timers';
import { midSentence } from '@/lib/domain/sides';

// Pure: several recipes on one clock, ending together. No React, Next or database here.
// Times are whole minutes since the epoch, so a dinner that runs past midnight stays in order.

export interface DishInput {
  id: string;
  name: string;
  steps: string[] | null;
  totalMinutes: number | null;
}

/** One thing to do: your hands first, then what it does on its own. */
export interface Task {
  dish: number;
  /** Its place in the dish. */
  index: number;
  /** The recipe's own step it came from; null when the recipe has no steps. */
  stepIndex: number | null;
  text: string;
  title: string;
  /** Minutes it holds the cook; at least 1. */
  hands: number;
  /** Minutes it then runs on its own; 0 when it does not. */
  alone: number;
  /** What it is doing meanwhile, or its first word: "Bake", "Slice". */
  verb: string;
  /** °F, when it is in the oven. */
  oven: number | null;
}

export interface PlannedTask extends Task {
  start: number;
  /** When its hands-on part ends, once that is later than planned. */
  until?: number;
}

export interface Plan {
  tasks: PlannedTask[];
  /** When everything is on the table. */
  dinner: number;
}

export interface DoneTask {
  dish: number;
  index: number;
  /** When its hands-on part ended. */
  at: number;
}

const ALONE = new Set(['Simmer', 'Boil', 'Bake', 'Roast', 'Rest', 'Chill', 'Marinate', 'Soak', 'Rise', 'Cool', 'Steam', 'Microwave']);
const ALONE_WORDS = /\b(oven|slow cooker|pressure cook|instant pot|refrigerat\w*|braise\w*|let (?:it |them )?(?:stand|sit)|stand|sit|set aside)\b/i;
const WATCHED = /\bstirring\s+(?:constantly|often|frequently)|\bwhisking\b|\b(?:per|each|on each|a) side\b/i;
const COVERED = /\bcover(?:ed)?\b|\blid on\b/i;
const PER_SIDE = /^[^.]{0,24}\b(?:per|on each|each|a) side\b/i;
const PREHEAT = /^(?:pre-?heat|heat|turn on) (?:the |your |an )?oven\b/i;
/** An oven is given this long to get hot when the recipe has less to do meanwhile. */
const HEAT_UP = 10;
const OVEN_TEMP = /(\d{3})\s*(?:°|º|degrees?)?\s*F\b|(\d{3})\s*(?:°|º|degrees)/i;

const wordsIn = (s: string): number => s.split(/\s+/).filter(Boolean).length;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** Sentences, kept whole: "375°F. Slice" splits, "1.5 cups" does not. */
function sentences(step: string): string[] {
  return step.trim().split(/(?<=[.!?])\s+(?=[\p{Lu}\d])/u).filter((s) => s.trim() !== '');
}

const onItsOwn = (text: string, known: string | null, minutes: number): boolean =>
  !WATCHED.test(text) && minutes >= 3 && (known === null ? ALONE_WORDS.test(text) : ALONE.has(known) || COVERED.test(text) || /\boven\b/i.test(text));

/** The times in a step that need the cook beside them: "7 minutes, stirring often". The others start with Next step. */
export function watchedTimes(text: string): FoundTime[] {
  return findTimes(text).filter((t) => {
    const named = timerName(text, t.at, -1);
    const twice = PER_SIDE.test(text.slice(t.at)) ? 2 : 1;
    return !onItsOwn(text, /^Step /.test(named) ? null : named, Math.max(1, Math.round((t.seconds * twice) / 60)));
  });
}

/** The minutes a piece of a step spends on its own and in your hands, from the times it names. */
function timesOf(text: string): { alone: number; busy: number; verb: string | null } {
  let alone = 0;
  let busy = 0;
  let verb: string | null = null;
  for (const t of findTimes(text)) {
    const named = timerName(text, t.at, -1);
    const known = /^Step /.test(named) ? null : named;
    const twice = PER_SIDE.test(text.slice(t.at)) ? 2 : 1;
    const minutes = Math.max(1, Math.round((t.seconds * twice) / 60));
    if (onItsOwn(text, known, minutes)) {
      alone += minutes;
      verb ??= known;
    } else busy += minutes;
  }
  return { alone, busy, verb };
}

/** A recipe's line, short enough to scan: its first sentence, cut where it naturally pauses. */
export function shortTitle(text: string): string {
  const first = (sentences(text)[0] ?? text).trim().replace(/[.!]+$/, '');
  if (first.length <= 48) return first;
  const pause = first.slice(12).search(/[,;(]|\s(?:until|over|for (?=\d|about)|while)\s/);
  const cut = pause === -1 ? first : first.slice(0, pause + 12).trim();
  if (cut.length <= 60) return cut;
  return `${cut.slice(0, 57).replace(/\s+\S*$/, '')}…`;
}

function ovenTemp(text: string): number | null {
  const m = OVEN_TEMP.exec(text);
  const f = m ? Number(m[1] ?? m[2]) : NaN;
  return f >= 200 && f <= 550 ? f : null;
}

const NO_STEPS_MINUTES = 15;
const MOST_GUESSED = 15;

/** A recipe as things to do, in its own order. Hands-on time the recipe does not say is shared out of its total. */
export function tasksOf(d: DishInput, dish: number): Task[] {
  const steps = (d.steps ?? []).map((s) => s.trim());
  const pieces: { text: string; stepIndex: number }[] = [];
  steps.forEach((step, stepIndex) => {
    let held: string[] = [];
    const flush = () => {
      if (held.length > 0) pieces.push({ text: held.join(' '), stepIndex });
      held = [];
    };
    for (const s of sentences(step)) {
      // Whatever follows a bake or a simmer happens after it, so it is a thing to do of its own.
      // Heating the oven is one too: it is done first, and the dish cannot bake until it is hot.
      if (held.length > 0 && (timesOf(held.join(' ')).alone > 0 || PREHEAT.test(s))) flush();
      held.push(s);
      if (PREHEAT.test(s)) flush();
    }
    flush();
  });
  if (pieces.length === 0) {
    const text = `Make the ${d.name}. This recipe has no steps yet.`;
    return [{ dish, index: 0, stepIndex: null, text, title: `Make the ${d.name}`, hands: Math.max(1, Math.round(d.totalMinutes ?? NO_STEPS_MINUTES)), alone: 0, verb: 'Make', oven: null }];
  }
  const times = pieces.map((p) => timesOf(p.text));
  const known = times.reduce((n, t) => n + t.alone + t.busy, 0);
  const weights = pieces.map((p) => clamp(wordsIn(p.text), 3, 40));
  const all = weights.reduce((a, b) => a + b, 0);
  const spare = d.totalMinutes === null ? null : Math.max(0, d.totalMinutes - known);
  let heat: number | null = null;
  const tasks = pieces.map((p, index): Task => {
    const { alone, busy, verb } = times[index];
    const guess = spare === null ? weights[index] / 8 : (spare * weights[index]) / all;
    const extra = Math.round(clamp(guess, 0, MOST_GUESSED));
    heat = ovenTemp(p.text) ?? heat;
    const inOven = alone > 0 && (verb === 'Bake' || verb === 'Roast' || /\boven\b/i.test(p.text));
    return {
      dish,
      index,
      stepIndex: p.stepIndex,
      text: p.text,
      title: shortTitle(p.text),
      hands: Math.max(1, busy + extra),
      alone,
      verb: verb ?? /^[\p{L}-]+/u.exec(p.text)?.[0] ?? 'Cook',
      oven: inOven ? heat : null,
    };
  });
  const heating = tasks.findIndex((t) => PREHEAT.test(t.text));
  const baking = tasks.findIndex((t, i) => i > heating && t.oven !== null);
  if (heating !== -1 && baking !== -1) {
    // Turning a dial, however long the recipe's words about it are.
    tasks[heating] = { ...tasks[heating], hands: 1 };
    const meanwhile = tasks.slice(heating, baking).reduce((n, t) => n + t.hands + t.alone, 0);
    if (meanwhile < HEAT_UP) tasks[heating] = { ...tasks[heating], alone: HEAT_UP - meanwhile, verb: 'Preheat' };
  }
  return tasks;
}

interface Slot {
  start: number;
  end: number;
}
const clash = (busy: Slot[], start: number, end: number): Slot | undefined => busy.find((b) => start < b.end && b.start < end);

/** Repeatable "random" numbers, so the same dinner always gets the same plan. */
function numbers(seed: number): () => number {
  let s = seed;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const TRIES = 300;
// What a minute costs. Food past its time in the oven is the worst, then a late dinner, then a dish that waits.
const COST = { late: 40, over: 12, waits: 2, long: 0.5 };

/**
 * One cook, several dishes, one finish. `left` is each dish's things still to do, in order. `ready` is when each dish can
 * go on (what it is doing on its own is over), or null when it has not started. Nothing starts before `now`. Dinner is
 * `target`, or as soon after it as the work allows.
 */
export function plan(o: { left: Task[][]; ready: (number | null)[]; target: number; now: number }): Plan {
  const { left, ready, target, now } = o;
  const onTheirOwn = Math.max(target, ...ready.map((r, i) => (left[i].length === 0 && r !== null ? r : target)));
  const total = left.reduce((n, l) => n + l.length, 0);
  if (total === 0) return { tasks: [], dinner: onTheirOwn };

  let best: { cost: number; plan: Plan } | null = null;
  const next = numbers(7);
  for (let t = 0; t < TRIES; t++) {
    const at = left.map((l) => l.length - 1);
    const deadline = left.map(() => 0);
    const busy: Slot[] = [];
    const placed: PlannedTask[] = [];
    while (placed.length < total) {
      const open = at.flatMap((i, d) => (i >= 0 ? [d] : []));
      const latest = (d: number): number => {
        const k = left[d][at[d]];
        let end = deadline[d] - k.alone;
        for (let hit = clash(busy, end - k.hands, end); hit; hit = clash(busy, end - k.hands, end)) end = hit.start;
        return end - k.hands;
      };
      // The first try always takes whatever can start latest; the others mostly do.
      const byLatest = open.map((d) => ({ d, s: latest(d) })).sort((a, b) => b.s - a.s || a.d - b.d);
      const pick = t === 0 || next() < 0.5 ? byLatest[0] : byLatest[Math.floor(next() * byLatest.length)];
      const k = left[pick.d][at[pick.d]];
      busy.push({ start: pick.s, end: pick.s + k.hands });
      placed.push({ ...k, start: pick.s });
      deadline[pick.d] = pick.s;
      at[pick.d]--;
    }
    // So far dinner is at 0. Put it on the clock: no thing may start before now, or before its dish is free.
    let dinner = onTheirOwn;
    for (const p of placed) {
      const d = left.findIndex((l) => l[0]?.dish === p.dish);
      const from = left[d][0].index === p.index ? Math.max(now, ready[d] ?? now) : now;
      dinner = Math.max(dinner, from - p.start);
    }
    for (const p of placed) p.start += dinner;
    placed.sort((a, b) => a.start - b.start);
    // Food whose time is up comes out now, not when the plan had a hole for it: what follows it moves up.
    const freeAt = new Map<number, number>();
    ready.forEach((r, d) => {
      if (r !== null && left[d].length > 0) freeAt.set(left[d][0].dish, Math.max(r, now));
    });
    let over = 0;
    for (const p of placed) {
      const from = freeAt.get(p.dish);
      if (from !== undefined && from < p.start) {
        const others = placed.filter((q) => q !== p).map((q) => ({ start: q.start, end: q.start + q.hands }));
        let s = from;
        for (let hit = clash(others, s, s + p.hands); hit; hit = clash(others, s, s + p.hands)) s = hit.end;
        if (s < p.start) p.start = s;
        over += p.start - from;
      }
      if (p.alone > 0) freeAt.set(p.dish, p.start + p.hands + p.alone);
      else freeAt.delete(p.dish);
    }
    placed.sort((a, b) => a.start - b.start);
    let waits = 0;
    for (const l of left) {
      if (l.length === 0) continue;
      waits += dinner - Math.max(...placed.filter((p) => p.dish === l[0].dish).map((p) => p.start + p.hands + p.alone));
    }
    const cost = COST.late * (dinner - target) + COST.over * over + COST.waits * waits + COST.long * (dinner - placed[0].start);
    if (best === null || cost < best.cost - 1e-9) best = { cost, plan: { tasks: placed, dinner } };
  }
  return (best as { plan: Plan }).plan;
}

/** The plan for what is left, given what is done and (when a timer says so) when a dish's wait ends. */
export function planFrom(o: { dishes: Task[][]; done: DoneTask[]; target: number; now: number; readyAt?: (t: Task) => number | null }): Plan {
  const left = o.dishes.map((l, d) => l.filter((t) => !o.done.some((x) => x.dish === d && x.index === t.index)));
  const ready = o.dishes.map((l, d) => {
    const mine = o.done.filter((x) => x.dish === d).sort((a, b) => a.index - b.index).at(-1);
    if (!mine) return null;
    const task = l.find((t) => t.index === mine.index);
    return task && task.alone > 0 ? (o.readyAt?.(task) ?? mine.at + task.alone) : mine.at;
  });
  return plan({ left, ready, target: o.target, now: o.now });
}

export interface TimelineRow {
  kind: 'task' | 'free';
  task: PlannedTask | null;
  done: boolean;
  start: number;
  /** For `free`: how long. */
  minutes: number;
  /** From this row to the next, for each dish: your hands, on its own, or nothing. */
  lanes: ('hands' | 'alone' | null)[];
}

const WORTH_SAYING = 10;

/** The rows of the timeline: what is done, what is left, and the breaks worth sitting down for. */
export function timelineRows(dishes: Task[][], done: DoneTask[], p: Plan): TimelineRow[] {
  const past = done.flatMap((x): PlannedTask[] => {
    const t = dishes[x.dish]?.find((k) => k.index === x.index);
    return t ? [{ ...t, start: x.at - t.hands }] : [];
  });
  const all = [...past.map((task) => ({ task, done: true })), ...p.tasks.map((task) => ({ task, done: false }))];
  const lanesAt = (from: number, upto: number): TimelineRow['lanes'] =>
    dishes.map((_, d) => {
      const mine = all.slice(0, upto).filter((r) => r.task.dish === d);
      const last = mine.at(-1)?.task;
      if (!last) return null;
      return (last.until ?? last.start + last.hands) > from ? 'hands' : 'alone';
    });
  const rows: TimelineRow[] = [];
  let handsFree = 0;
  all.forEach((r, i) => {
    const gap = r.task.start - handsFree;
    if (i > 0 && !r.done && gap >= WORTH_SAYING) {
      rows.push({ kind: 'free', task: null, done: false, start: handsFree, minutes: gap, lanes: lanesAt(handsFree, i) });
    }
    rows.push({ kind: 'task', task: r.task, done: r.done, start: r.task.start, minutes: 0, lanes: lanesAt(r.task.start, i + 1) });
    handsFree = Math.max(handsFree, r.task.until ?? r.task.start + r.task.hands);
  });
  return rows;
}

const spans = (m: number): string => (m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} hr` : `${Math.floor(m / 60)} hr ${m % 60} min`);

/** "Ratatouille, 10 min", "Pilaf, 5 min, then 15 min on its own". */
export function taskDetail(t: Task, dishName: string): string {
  if (t.alone === 0) return `${dishName}, ${spans(t.hands)}`;
  if (t.hands <= 2) return `${dishName}, ${spans(t.alone)} on its own`;
  return `${dishName}, ${spans(t.hands)}, then ${spans(t.alone)} on its own`;
}

export const spanWords = spans;

const DOING: Record<string, string> = {
  Simmer: 'Simmering', Boil: 'Boiling', Bake: 'In the oven', Roast: 'In the oven', Rest: 'Resting', Chill: 'Chilling', Marinate: 'Marinating',
  Soak: 'Soaking', Rise: 'Rising', Cool: 'Cooling', Steam: 'Steaming', Microwave: 'In the microwave', Preheat: 'Oven heating',
};

/** What a dish is doing without you: "In the oven", "Simmering". */
export function doingWords(t: Task): string {
  return t.oven !== null ? 'In the oven' : (DOING[t.verb] ?? 'Cooking on its own');
}

/** What the oven has to say: dishes that share it, and dishes that want it at different heats at the same time. */
export function ovenNote(tasks: PlannedTask[], names: string[]): string | null {
  const baking = tasks.filter((t) => t.oven !== null);
  const second = names.map(midSentence);
  for (const a of baking) {
    for (const b of baking) {
      if (a.dish >= b.dish) continue;
      const from = Math.max(a.start + a.hands, b.start + b.hands);
      const to = Math.min(a.start + a.hands + a.alone, b.start + b.hands + b.alone);
      if (from >= to) continue;
      if (Math.abs((a.oven as number) - (b.oven as number)) <= 25) {
        return a.oven === b.oven
          ? `${names[a.dish]} and ${second[b.dish]} share the oven at ${a.oven}°F.`
          : `${names[a.dish]} and ${second[b.dish]} share the oven. Keep it at ${a.oven}°F.`;
      }
      return `${names[a.dish]} wants the oven at ${a.oven}°F and ${second[b.dish]} at ${b.oven}°F at the same time. Pick one heat and check them early.`;
    }
  }
  return null;
}

/** The heat a recipe bakes at, or null when it never uses the oven. */
export function ovenHeat(d: DishInput): number | null {
  return tasksOf(d, 0).find((t) => t.oven !== null)?.oven ?? null;
}

/** "5:05", in the household's own time zone. */
export function clockAt(minute: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone })
    .format(new Date(minute * 60_000))
    .replace(/\s*[AP]M$/i, '');
}

export const minuteOf = (ms: number): number => Math.floor(ms / 60_000);

/** Today's "HH:MM" in that time zone, as a minute. */
export function todayAt(hhmm: string, now: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).formatToParts(new Date(now * 60_000));
  const part = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const [h, m] = hhmm.split(':').map(Number);
  return now - (part('hour') * 60 + part('minute')) + h * 60 + m;
}

/** A minute as "HH:MM" on that time zone's clock. */
export function hhmmAt(minute: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(minute * 60_000));
}

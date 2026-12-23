/**
 * How large a dinner's name can be set on its plum cover, as a share of the cover's width (cqw units): the longest
 * word must fit on one line, and a long name must not take more than about four lines.
 */
export function coverSize(name: string): number {
  const words = name.trim().split(/\s+/);
  const longest = Math.max(1, ...words.map((w) => Array.from(w).length));
  // The condensed face runs about 0.47 em a letter; the cover keeps 8% of its width as margin.
  const byWord = 92 / (longest * 0.47);
  const length = Array.from(name.trim()).length;
  const byLength = length <= 24 ? 21 : length <= 40 ? 17 : length <= 64 ? 13 : 10;
  return Math.round(Math.min(byWord, byLength) * 10) / 10;
}

/** The line over tonight's name, in words: "Tonight, 55 minutes, everyone vegetarian". */
export function tonightLine({ minutes, note, busy }: { minutes: number | null; note: string; busy: boolean }): string {
  const h = minutes === null ? 0 : Math.floor(minutes / 60);
  const m = minutes === null ? 0 : Math.round(minutes % 60);
  const time =
    minutes === null || minutes <= 0
      ? null
      : [h > 0 ? `${h} hour${h === 1 ? "" : "s"}` : "", m > 0 ? `${m} minutes` : ""].filter(Boolean).join(" ");
  const who = note.split(" · ").filter(Boolean).map((p) => p.replace(/^Everyone/, "everyone"));
  return ["Tonight", busy ? "a busy night" : null, time, ...who].filter(Boolean).join(", ");
}

/** The way into Plan my week, said with what is left to plan. */
export const planOpenLine = (open: number): string => (open === 1 ? "Plan the open night" : `Plan the ${open} open nights`);

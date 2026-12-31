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

/** How many lines the name takes on its cover at that size. */
export function coverLines(name: string): number {
  const perLine = 92 / (coverSize(name) * 0.47);
  let lines = 1;
  let used = 0;
  for (const word of name.trim().split(/\s+/)) {
    const n = Array.from(word).length;
    if (used > 0 && used + 1 + n > perLine) {
      lines += 1;
      used = n;
    } else used += (used > 0 ? 1 : 0) + n;
  }
  return lines;
}

/** The font size on the cover: as wide as fits, and never so tall that the first line runs off the top of a cover that is wider than it is high. --bk-cover-u is one share of its width, --bk-cover-air the room kept over and under the words. */
export const coverFont = (name: string): string =>
  `min(calc(${coverSize(name)} * var(--bk-cover-u, 1cqw)), calc((100cqh - var(--bk-cover-air, 1.5rem)) / ${Math.round(coverLines(name) * 104) / 100}))`;

/** "40 minutes", "1 hour 10 minutes"; null while unknown. */
function timeWords(minutes: number | null): string | null {
  if (minutes === null || minutes <= 0) return null;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return [h > 0 ? `${h} hour${h === 1 ? "" : "s"}` : "", m > 0 ? `${m} minutes` : ""].filter(Boolean).join(" ");
}

const whoParts = (note: string): string[] => note.split(" · ").filter(Boolean).map((p) => p.replace(/^Everyone/, "everyone"));

/** The line under a dinner's name on its own page: "Friday, 40 minutes, everyone vegetarian". */
export function dinnerLine({ day, minutes, note }: { day: string; minutes: number | null; note: string }): string {
  return [day, timeWords(minutes), ...whoParts(note)].filter(Boolean).join(", ");
}

/** The line over the leading dinner's name, after "Tonight" or "First up on Sunday": "a quick night", "55 minutes". Short, so it stays one line. */
export const tonightParts = ({ minutes, busy }: { minutes: number | null; busy: boolean }): string[] =>
  [busy ? "a quick night" : null, timeWords(minutes)].filter((p): p is string => !!p);

/** The line under the leading dinner's name: who eats what, and what goes beside it. "Everyone vegetarian, Theo: tofu instead". */
export const whoLine = (note: string): string => note.split(" · ").filter(Boolean).map((p, i) => (i === 0 ? p : p.replace(/^Everyone/, "everyone"))).join(", ");

/** A long dish name is set a step or two smaller, so it stands on two or three full lines and leaves room for what is under it. */
export function nameSize(name: string): string {
  const n = Array.from(name.trim()).length;
  return n > 38 ? "text-masthead" : n > 30 ? "text-question" : "text-tonight";
}

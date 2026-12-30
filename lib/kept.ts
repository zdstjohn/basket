import { writesSoFar } from "@/lib/db/writes";

/**
 * What a screen last showed, kept while the app is open so coming back to it shows it at once. The screen still reads
 * everything again. Dropped as soon as this phone changes any of it, so a screen never opens on what was just changed.
 */
export function kept<T>() {
  let is: { household: string; at: number; what: T } | null = null;
  return {
    get: (household: string): T | null => (is && is.household === household && is.at === writesSoFar() ? is.what : null),
    /** `at`: writesSoFar() from before the reading began. */
    set: (household: string, what: T, at: number): void => {
      is = { household, at, what };
    },
  };
}

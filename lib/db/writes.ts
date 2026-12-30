/**
 * Counts the changes this phone makes to what the week and the favorites show, so a screen kept from a moment ago is
 * only shown again when nothing has changed since. Checking off groceries is not one of them: the list keeps its own copy.
 */
const TABLES = /\/rest\/v1\/(week_meals|week_sides|weeks|meals|people|households|basics|meal_verdicts|rpc\/prep_mark)\b/;

/** What the pages themselves carry from the server: the household and its people. */
const HOUSEHOLD = /\/rest\/v1\/(people|households)\b/;
const heard = new Set<() => void>();
/** Calls `fn` when this phone has changed the household or its people. Returns the function that stops it. */
export function onHouseholdWrite(fn: () => void): () => void {
  heard.add(fn);
  return () => void heard.delete(fn);
}
/** For a change made through one of our own routes, which `watchWrites` does not see. */
export const householdWritten = (): void => heard.forEach((fn) => fn());

let count = 0;
export const writesSoFar = (): number => count;

const urlOf = (input: Parameters<typeof fetch>[0]): string => (typeof input === "string" ? input : input instanceof URL ? input.href : input.url);

/** What a phone notes about a photo it has just drawn (its size, its blurred preview). Nothing a person changed. */
function onlyMeasured(body: unknown): boolean {
  if (typeof body !== "string" || !body.startsWith("{")) return false;
  try {
    const keys = Object.keys(JSON.parse(body) as object);
    return keys.length > 0 && keys.every((k) => k === "photo_width" || k === "photo_preview");
  } catch {
    return false;
  }
}

const isWrite = (input: Parameters<typeof fetch>[0], init?: RequestInit): boolean => {
  const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
  if (method === "GET" || method === "HEAD" || onlyMeasured(init?.body)) return false;
  return TABLES.test(urlOf(input));
};

/** Counted as it leaves and again when it is answered: a read made in between may or may not have seen it. */
export function watchWrites(inner: typeof fetch): typeof fetch {
  return (input, init) => {
    if (!isWrite(input, init)) return inner(input, init);
    count++;
    return inner(input, init).finally(() => {
      count++;
      if (HOUSEHOLD.test(urlOf(input))) householdWritten();
    });
  };
}

/**
 * Counts the changes this phone makes to what the week and the favorites show, so a screen kept from a moment ago is
 * only shown again when nothing has changed since. Checking off groceries is not one of them: the list keeps its own copy.
 */
const TABLES = /\/rest\/v1\/(week_meals|week_sides|weeks|meals|people|households|basics|meal_verdicts|rpc\/prep_mark)\b/;

let count = 0;
export const writesSoFar = (): number => count;

const isWrite = (input: Parameters<typeof fetch>[0], init?: RequestInit): boolean => {
  const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
  if (method === "GET" || method === "HEAD") return false;
  return TABLES.test(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
};

/** Counted as it leaves and again when it is answered: a read made in between may or may not have seen it. */
export function watchWrites(inner: typeof fetch): typeof fetch {
  return (input, init) => {
    if (!isWrite(input, init)) return inner(input, init);
    count++;
    return inner(input, init).finally(() => {
      count++;
    });
  };
}

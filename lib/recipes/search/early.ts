export type Settled<T> = PromiseSettledResult<T> | { status: 'pending' };

/**
 * Like Promise.allSettled, but stops waiting for slow pages (Dec 18 speed pass: the slowest page set the whole
 * search's time, p75 4.7 s). Resolves at the first of:
 *  - `enough` good results are in;
 *  - `softMs` has passed and at least one good result exists (counting `have` found earlier);
 *  - every promise has settled.
 * Pages still loading come back as { status: 'pending' }. Each page keeps its own fetch timeout, so with no good
 * result yet this waits as long as the old search did.
 */
export function settleEarly<T>(
  tasks: Promise<T>[],
  isGood: (value: T) => boolean,
  opts: { enough: number; softMs: number; have: number },
): Promise<Settled<T>[]> {
  const out: Settled<T>[] = tasks.map(() => ({ status: 'pending' }));
  if (tasks.length === 0 || opts.enough <= 0) return Promise.resolve(out);
  return new Promise((resolve) => {
    let left = tasks.length;
    let good = 0;
    let softPassed = false;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(out.map((s) => ({ ...s })));
    };
    const timer = setTimeout(() => {
      softPassed = true;
      if (good + opts.have > 0) finish();
    }, opts.softMs);
    tasks.forEach((t, i) => {
      t.then(
        (value) => {
          out[i] = { status: 'fulfilled', value };
          if (isGood(value)) good += 1;
        },
        (reason: unknown) => {
          out[i] = { status: 'rejected', reason };
        },
      ).then(() => {
        left -= 1;
        if (left === 0 || good >= opts.enough || (softPassed && good + opts.have > 0)) finish();
      });
    });
  });
}

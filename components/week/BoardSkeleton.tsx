import { Loading } from "@/components/ui/states";

/**
 * The pinboard while the week loads: printed tiles on the ground, the same shape and paper edge as a planned day,
 * with one wrapper pulsing (stopped under reduced motion). Pins and tape wait for real dinners.
 */
export function BoardSkeleton() {
  return (
    <div>
      <div aria-hidden="true" className="bk-skeleton-group grid grid-cols-2 items-start gap-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-md bg-surface shadow-print">
            <div className="px-[var(--bk-print-edge)] pt-[var(--bk-print-edge)]">
              <div className="bk-skeleton-block aspect-tile rounded-print" />
            </div>
            <div className="flex flex-col gap-2 px-2.5 py-2">
              <div className="bk-skeleton-block h-3 w-full rounded-xs" />
              <div className="bk-skeleton-block h-3 w-2/3 rounded-xs" />
            </div>
          </div>
        ))}
      </div>
      <Loading label="Loading this week" />
    </div>
  );
}

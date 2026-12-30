import { Clock } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { busyLine } from "@/lib/domain/busy";
import type { Day } from "@/lib/domain/weeks";

/** Under the last day: which nights are busy, and the button that changes them. */
export function BusyLine({ days, weekDays, onOpen }: { days: Day[]; weekDays: Day[]; onOpen: () => void }) {
  const any = weekDays.some((d) => days.includes(d));
  return (
    <div data-testid="busy-line" className="mt-2 flex min-h-11 flex-wrap items-center gap-x-2">
      <Icon icon={Clock} size={18} className="text-ink-soft" />
      <p className="min-w-0 grow basis-32 text-small text-ink-soft">{busyLine(days, weekDays)}</p>
      <button type="button" onClick={onOpen} aria-label={any ? "Change busy nights" : undefined} className="inline-flex min-h-11 ml-auto shrink-0 items-center px-2 text-small font-semibold text-ink bk-press">
        {any ? "Change" : "Mark busy nights"}
      </button>
    </div>
  );
}

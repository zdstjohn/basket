import Link from "next/link";
import { Plus } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import type { Day } from "@/lib/domain/weeks";
import { dayShort } from "@/lib/week/format";

/** A day with no dinner: a dashed link to add one. `wide` is tonight's row, a little taller. A busy night asks for a quick dinner. */
export function OpenDay({
  day,
  slot,
  tonight,
  wide,
  busy,
}: {
  day: Day;
  slot: string;
  tonight?: boolean;
  wide?: boolean;
  busy?: boolean;
}) {
  return (
    <Link
      href={`/week/add?day=${day}&slot=${slot}`}
      // A laptop's seven narrow columns: the day, then the plus and words, stacked so nothing spills sideways.
      className={`flex w-full flex-1 items-center gap-2 rounded-md border-2 border-dashed border-line-strong px-3 text-ink no-underline bk-press bk-lift wide:flex-col wide:items-start wide:justify-center wide:py-3 ${
        wide ? "min-h-13" : "min-h-12"
      }`}
    >
      <span className="mr-auto flex flex-col wide:mr-0">
        <span className={`text-label bk-caps ${tonight ? "text-accent" : "text-ink-soft"}`}>
          {tonight ? `Tonight · ${dayShort(day)}` : dayShort(day)}
        </span>
        {busy && (
          <span aria-hidden="true" className="text-label text-ink-soft">
            Busy
          </span>
        )}
      </span>
      {/* A laptop's narrow columns: no pill, the plus and words stack and wrap inside the dashed card. */}
      <span className="flex items-center gap-1 rounded-pill bg-surface py-2 pl-2 pr-3 text-accent shadow-card wide:flex-col wide:items-start wide:bg-transparent wide:p-0 wide:shadow-none">
        <Icon icon={Plus} size={18} />
        <span className="text-small font-bold">
          {busy ? "Add a quick dinner" : "Add dinner"}
          {busy && <span className="sr-only">, busy night</span>}
        </span>
      </span>
    </Link>
  );
}

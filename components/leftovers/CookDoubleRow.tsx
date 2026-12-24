import type { Ref } from "react";
import { History } from "lucide-react";
import { useSayWeek } from "@/components/week/WeekScope";
import { Icon } from "@/components/ui/Icon";
import type { CookState } from "@/lib/domain/leftovers";
import { ghostButton } from "@/lib/ui";
import { doneBox, OFFLINE_LINE } from "@/lib/week/leftover-copy";

/** On a cooking night: the ask ("Cook double") while it is the usual amount, the done box once it is not. */
export function CookDoubleRow({
  state,
  disabled,
  offline,
  buttonRef,
  onOpen,
}: {
  state: CookState;
  disabled: boolean;
  offline: boolean;
  /** The button that opens the picker, so focus can come back to it. */
  buttonRef?: Ref<HTMLButtonElement>;
  onOpen: () => void;
}) {
  const sayWeek = useSayWeek();
  const box = doneBox(state);
  return (
    <div data-testid="cook-double" className="flex flex-col gap-2">
      {box ? (
        <section className="flex items-center gap-3 rounded-md bg-sunk py-2 pl-3 pr-2">
          <Icon icon={History} size={18} className="text-ink" />
          <div className="min-w-0 flex-1">
            <p className="text-small font-semibold text-ink">{box.head}</p>
            <p className="text-small text-ink-soft">{box.sub}</p>
          </div>
          <button
            ref={buttonRef}
            type="button"
            aria-label="Change leftovers night"
            disabled={disabled || offline}
            onClick={onOpen}
            className={`${ghostButton} shrink-0`}
          >
            Change
          </button>
        </section>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-md border border-line py-2 pl-3 pr-2">
          <p className="min-w-0">
            <span className="block text-small font-semibold text-ink">Leftovers night</span>
            <span className="block text-small text-ink-soft">Cook once, eat it twice.</span>
          </p>
          <button ref={buttonRef} type="button" disabled={disabled || offline} onClick={onOpen} className={`${ghostButton} shrink-0`}>
            Cook double
          </button>
        </div>
      )}
      {offline && <p className="text-small text-ink-soft">{sayWeek(OFFLINE_LINE)}</p>}
    </div>
  );
}

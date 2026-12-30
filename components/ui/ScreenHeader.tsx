import type { ReactNode } from "react";
import { ChevronLeft, X } from "lucide-react";
import { IconButton } from "./Button";

/**
 * The top of a screen: an optional back or close button, the title, an action on the right, then anything that belongs under the title.
 * It owns the screen's top inset.
 */
export function ScreenHeader({
  title,
  action,
  below,
  back,
  size = "display",
  stacked = false,
}: {
  title: string;
  action?: ReactNode;
  below?: ReactNode;
  /** A way out: a back chevron on the left by default, or an X on the right with `icon: "close"`. */
  back?: { href: string; label: string; icon?: "back" | "close" };
  size?: "display" | "title";
  /** The buttons on their own row, with the title under them across the whole width: for a title that is a sentence. */
  stacked?: boolean;
}) {
  const heading = (
    <h1 className={`min-w-0 flex-1 font-display text-ink ${size === "title" ? "text-title" : stacked ? "text-question text-balance" : "text-display"}`}>{title}</h1>
  );
  return (
    <header data-bk-header className="bk-gutter pt-[var(--bk-title-top)] pb-2 wide:pt-[var(--bk-safe-top)]">
      <div className="flex min-h-11 items-center gap-2">
        {back && back.icon !== "close" && <IconButton icon={ChevronLeft} size={26} label={back.label} href={back.href} className="-ml-2.5" />}
        {stacked ? <span className="flex-1" /> : heading}
        {/* A round of air is part of every button here: the last one hangs over by it, so its icon ends with the page. */}
        {(action || back?.icon === "close") && (
          <div className="-mr-2.5 flex shrink-0 items-center gap-2">
            {action}
            {back?.icon === "close" && <IconButton icon={X} label={back.label} href={back.href} />}
          </div>
        )}
      </div>
      {stacked && heading}
      {below}
    </header>
  );
}

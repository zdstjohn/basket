/** "2 more take longer, or don’t say how long." and its "Show all 5"; in a box when no card is shown. */
export function HiddenLine({
  words,
  onShowAll,
  boxed = false,
  className = "",
}: {
  words: { text: string; action: string };
  onShowAll?: () => void;
  boxed?: boolean;
  className?: string;
}) {
  return (
    <div
      data-testid="quick-hidden"
      className={`mt-3 flex flex-wrap items-center gap-x-2 ${boxed ? "rounded-md bg-surface shadow-card px-3 py-2" : ""} ${className}`}
    >
      <p className="min-w-0 flex-1 text-small text-ink-soft">{words.text}</p>
      {onShowAll && (
        <button type="button" onClick={onShowAll} className="inline-flex min-h-11 shrink-0 items-center px-2 text-small font-semibold text-ink bk-press">
          {words.action}
        </button>
      )}
    </div>
  );
}

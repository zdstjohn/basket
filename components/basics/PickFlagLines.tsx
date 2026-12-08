import { TriangleAlert } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { LABELS_LINE, type PickLine } from "@/lib/week/basics-copy";

/**
 * The allergy and won't-eat lines under a pick, drawn like FlagLines on a recipe card. With `labelsLine`, it ends with the
 * standing line about packaged foods. Nothing is drawn with no lines and no labels line.
 */
export function PickFlagLines({ lines, labelsLine = false }: { lines: PickLine[]; labelsLine?: boolean }) {
  if (lines.length === 0 && !labelsLine) return null;
  return (
    <div className="flex flex-col gap-1">
      {lines.map((l, i) =>
        l.kind === "allergy" ? (
          <div key={`a${i}`} role="note" className="flex items-start gap-2 break-words">
            <Icon icon={TriangleAlert} size={18} className="mt-0.5 text-error" />
            <div className="min-w-0">
              {l.head && <p className="text-small font-semibold text-error">{l.head}</p>}
              <p className="text-small text-ink">{l.body}</p>
            </div>
          </div>
        ) : (
          <p key={`d${i}`} className="break-words text-small text-ink-soft">
            {l.body}
          </p>
        ),
      )}
      {labelsLine && <p className="text-small text-ink-soft">{LABELS_LINE}</p>}
    </div>
  );
}

import type { ReactElement } from "react";
import { X } from "lucide-react";
import { Button, IconButton } from "@/components/ui/Button";
import { screenTop } from "@/lib/ui";

/** The top of the cook screen: stop, where you are over the meal's name, and (on a step) Ingredients. Sticks to the top. */
export function CookTopBar({
  label,
  name,
  onStop,
  onIngredients,
}: {
  label: string;
  name: string;
  onStop: () => void;
  onIngredients?: () => void;
}): ReactElement {
  return (
    <header className={`sticky top-0 z-10 flex items-center gap-2 bg-ground bk-gutter pb-2 ${screenTop}`}>
      <IconButton icon={X} label="Stop cooking" onClick={onStop} />
      <div className="min-w-0 flex-1">
        <p className="text-small font-semibold text-ink">{label}</p>
        <p className="truncate text-small text-ink-soft">{name}</p>
      </div>
      {onIngredients && (
        <Button variant="ghost" className="shrink-0" onClick={onIngredients}>
          Ingredients
        </Button>
      )}
    </header>
  );
}

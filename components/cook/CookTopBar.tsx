import type { ReactElement, ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { Button, IconButton } from "@/components/ui/Button";
import { photoButton, screenTop } from "@/lib/ui";

/**
 * The top of the cook screen: stop, and (on a step) Ingredients. It stays in reach while the page scrolls. Over the dish's
 * photo the two are solid round buttons and the bar has no ground of its own; without one it is a plain bar.
 */
export function CookTopBar({
  onPhoto,
  onStop,
  onIngredients,
  children,
}: {
  onPhoto: boolean;
  onStop: () => void;
  onIngredients?: () => void;
  /** A finished timer, under the buttons. */
  children?: ReactNode;
}): ReactElement {
  return (
    <header className={`sticky top-0 z-10 ${onPhoto ? "h-0" : "bg-ground"}`}>
      <div className={`bk-gutter flex items-center justify-between gap-2 pb-2 ${onPhoto ? "pt-[calc(var(--bk-safe-top)+0.5rem)]" : screenTop}`}>
        <IconButton onPhoto={onPhoto} size={onPhoto ? 22 : 24} icon={ChevronLeft} label="Stop cooking" onClick={onStop} className={onPhoto ? "" : "-ml-2.5"} />
        {onIngredients &&
          (onPhoto ? (
            <button type="button" onClick={onIngredients} className={`${photoButton} w-auto! px-5 text-small font-semibold`}>
              Ingredients
            </button>
          ) : (
            <Button variant="ghost" className="shrink-0" onClick={onIngredients}>
              Ingredients
            </Button>
          ))}
      </div>
      {children && <div className="bk-gutter pb-2">{children}</div>}
    </header>
  );
}

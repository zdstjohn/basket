import type { ReactElement, ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { Button, IconButton } from "@/components/ui/Button";
import { photoButton, photoTop, screenTop } from "@/lib/ui";

/**
 * The top of the cook screen: stop, and (on a step) Ingredients. It stays in reach while the page scrolls. Over the dish's
 * photo the two are solid round buttons and the bar has no ground of its own; without one it is a plain bar.
 */
export function CookTopBar({
  onPhoto,
  onStop,
  onIngredients,
  onCard,
  children,
}: {
  onPhoto: boolean;
  onStop: () => void;
  onIngredients?: () => void;
  /** Given when the recipe kept its card. */
  onCard?: () => void;
  /** A finished timer, under the buttons. */
  children?: ReactNode;
}): ReactElement {
  return (
    <header className={`sticky top-0 z-10 ${onPhoto ? "h-0" : "bg-ground"}`}>
      <div className={`bk-gutter flex items-center justify-between gap-2 pb-2 ${onPhoto ? photoTop : screenTop}`}>
        <IconButton onPhoto={onPhoto} size={onPhoto ? 22 : 24} icon={ChevronLeft} label="Stop cooking" onClick={onStop} className={onPhoto ? "" : "-ml-2.5"} />
        <div className="flex gap-2">
          {onCard && <BarWords onPhoto={onPhoto} label="See the card" onClick={onCard} />}
          {onIngredients && <BarWords onPhoto={onPhoto} label="Ingredients" onClick={onIngredients} />}
        </div>
      </div>
      {children && <div className="bk-gutter pb-2">{children}</div>}
    </header>
  );
}

function BarWords({ onPhoto, label, onClick }: { onPhoto: boolean; label: string; onClick: () => void }): ReactElement {
  return onPhoto ? (
    <button type="button" onClick={onClick} className={`${photoButton} w-auto! px-4 text-body font-semibold`}>
      {label}
    </button>
  ) : (
    <Button variant="ghost" className="shrink-0 max-[389px]:px-3!" onClick={onClick}>
      {label}
    </Button>
  );
}

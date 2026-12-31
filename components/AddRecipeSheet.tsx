"use client";

import { useRef, type ReactElement } from "react";
import Link from "next/link";
import { Camera, ChevronRight, Link as LinkIcon, PencilLine, ScanSearch, Search } from "lucide-react";
import { Sheet } from "@/components/Sheet";
import { Icon } from "@/components/ui/Icon";

/** Where a way leads: another screen, or something on this one. */
type Way = { href: string } | { onClick: () => void };

const ROW = "flex min-h-15 w-full items-center gap-3 py-2 text-left text-ink no-underline bk-press";

/** The ways a recipe gets into Basket. The same words from Recipes and from Add a dinner; a way not given is left out. */
export function AddRecipeSheet({
  search,
  photo,
  paste,
  type,
  onDish,
  onClose,
}: {
  search?: Way;
  photo?: Way;
  paste: Way;
  type: Way;
  /** A photo of a finished dish, to find a recipe like it. */
  onDish?: (file: File) => void;
  onClose: () => void;
}): ReactElement {
  const dish = useRef<HTMLInputElement>(null);
  const ways = [
    { icon: Search, name: "Find one online", about: "Search by dish or ingredient", to: search },
    { icon: Camera, name: "Take a photo", about: "A handwritten card or a cookbook page", to: photo },
    { icon: LinkIcon, name: "Paste a link", about: "Or the words of a recipe", to: paste },
    { icon: PencilLine, name: "Type it in", about: "A name and what goes in it", to: type },
    { icon: ScanSearch, name: "Match a dish", about: "A photo of a meal, to find one like it", to: onDish && ("dish" as const) },
  ];
  return (
    <Sheet label="Add a recipe" title="Add a recipe" onClose={onClose}>
      <nav aria-label="Ways to add a recipe" className="flex flex-col divide-y divide-line px-4 pb-4">
        {ways.map(({ icon, name, about, to }) => {
          if (!to) return null;
          const inside = (
            <>
              <Icon icon={icon} size={22} />
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold">{name}</span>
                <span className="block text-meta text-ink-soft">{about}</span>
              </span>
              <Icon icon={ChevronRight} size={18} />
            </>
          );
          return to === "dish" ? (
            <button key={name} type="button" onClick={() => dish.current?.click()} className={ROW}>
              {inside}
            </button>
          ) : "href" in to ? (
            <Link key={name} href={to.href} className={ROW}>
              {inside}
            </Link>
          ) : (
            <button key={name} type="button" onClick={to.onClick} className={ROW}>
              {inside}
            </button>
          );
        })}
      </nav>
      {onDish && (
        <input
          ref={dish}
          type="file"
          accept="image/*"
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="dish-photo"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onDish(f);
          }}
        />
      )}
    </Sheet>
  );
}

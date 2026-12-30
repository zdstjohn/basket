"use client";

import { useRef } from "react";
import { tabWord } from "@/lib/ui";

/** The tab bar of a screen: words on a hairline, the chosen one underlined. It scrolls sideways when the words do not fit. Arrow keys move and select; only the selected tab is a tab stop. The caller renders the role="tabpanel" with id={panelId}. */
export function Tabs<T extends string>({
  label,
  items,
  active,
  onChange,
  panelId,
}: {
  label: string;
  items: { id: T; label: string; detail?: string; /** Holds the place of a detail that is on its way. */ room?: boolean }[];
  active: T;
  onChange: (id: T) => void;
  panelId: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function go(index: number) {
    const next = (index + items.length) % items.length;
    onChange(items[next].id);
    refs.current[next]?.focus();
  }

  return (
    <div className="bk-scroll-x -mx-4 px-4" data-scroll-x>
      <div role="tablist" aria-label={label} className="flex w-max min-w-full gap-[var(--bk-tab-gap)] pb-px bk-underline">
      {items.map((it, i) => {
        const on = it.id === active;
        return (
          <button
            key={it.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`${panelId}-tab-${it.id}`}
            type="button"
            role="tab"
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on || (i === 0 && !items.some((x) => x.id === active)) ? 0 : -1}
            onClick={() => onChange(it.id)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                go(i + 1);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                go(i - 1);
              } else if (e.key === "Home") {
                e.preventDefault();
                go(0);
              } else if (e.key === "End") {
                e.preventDefault();
                go(items.length - 1);
              }
            }}
            className={`${tabWord} transition-colors duration-[var(--bk-dur-fast)] ease-out ${
              on ? "border-b-accent text-ink" : "border-b-transparent text-ink-soft"
            }`}
          >
            {it.detail ? `${it.label}, ${it.detail}` : it.label}
            {it.room && !it.detail && <span aria-hidden="true" className="invisible">, 20</span>}
          </button>
        );
      })}
      </div>
    </div>
  );
}

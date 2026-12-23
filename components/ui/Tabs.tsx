"use client";

import { useRef } from "react";

/** The tab bar of a screen: words on a hairline, the chosen one underlined. It scrolls sideways when the words do not fit. Arrow keys move and select; only the selected tab is a tab stop. The caller renders the role="tabpanel" with id={panelId}. */
export function Tabs<T extends string>({
  label,
  items,
  active,
  onChange,
  panelId,
}: {
  label: string;
  items: { id: T; label: string; detail?: string }[];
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
      <div role="tablist" aria-label={label} className="flex w-max min-w-full gap-5 shadow-[inset_0_-1px_0_var(--bk-line)]">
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
            className={`flex min-h-12 min-w-11 shrink-0 items-center justify-center gap-1 whitespace-nowrap border-b-[3px] text-small font-semibold transition-colors duration-[var(--bk-dur-fast)] ease-out ${
              on ? "border-accent text-ink" : "border-transparent text-ink-soft"
            }`}
          >
            {it.label}
            {it.detail && <span>{it.detail}</span>}
          </button>
        );
      })}
      </div>
    </div>
  );
}

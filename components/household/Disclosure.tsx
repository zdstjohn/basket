"use client";

import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { Icon } from "@/components/ui/Icon";

/** A line on the Household page: what it is, how it is set now, and a chevron that opens it in place. */
export function Disclosure({
  title,
  detail,
  anchor,
  startOpen = false,
  children,
}: {
  title: string;
  /** How it is set now, in a few words. */
  detail?: ReactNode;
  /** An address like /household#stores opens this one and brings it into view. */
  anchor?: string;
  startOpen?: boolean;
  children: ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(startOpen);
  const id = useId();
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!anchor || window.location.hash !== `#${anchor}`) return;
    // The address is read after mount: the server never sees a hash.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpen(true);
    section.current?.scrollIntoView({ block: "start" });
  }, [anchor]);
  return (
    <section ref={section} id={anchor} aria-label={title} className="scroll-mt-4 border-b border-line">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-15 w-full items-center gap-3 py-2.5 text-left text-ink"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-body font-semibold">{title}</span>
            {detail && <span className="block break-words text-small font-normal text-ink-soft">{detail}</span>}
          </span>
          <Icon
            icon={ChevronRight}
            size={18}
            className={`shrink-0 transition-transform duration-[var(--bk-dur-fast)] ease-out ${open ? "rotate-90" : ""}`}
          />
        </button>
      </h3>
      {/* Kept in the page while closed, so what it loads can be said in the line above. */}
      <div id={id} hidden={!open} className="pb-6">
        <div className="flex flex-col gap-3">{children}</div>
      </div>
    </section>
  );
}

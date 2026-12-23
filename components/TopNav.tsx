"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS, isOwnScreen, navOffline, useChosenTab } from "@/components/BottomNav";

/** The menu across the top on iPad landscape and laptops (the `wide` variant); the bottom bar takes over below that. */
export function TopNav() {
  const pathname = usePathname();
  const { chosen, choose } = useChosenTab(pathname);
  if (isOwnScreen(pathname)) return null;
  return (
    <nav aria-label="Main" className="hidden items-center justify-between gap-6 bk-gutter pt-4 wide:flex">
      <span className="font-display text-title text-ink">Basket</span>
      <div className="flex gap-6">
        {NAV_ITEMS.map(({ href, label }, i) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              onClick={(e) => {
                if (navOffline(href)) e.preventDefault();
                else if (!active) choose(href);
              }}
              className={`flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap border-b-[3px] text-small font-semibold no-underline transition-colors duration-[var(--bk-dur-fast)] ease-out ${
                i === chosen ? "border-accent text-ink" : "border-transparent text-ink-soft hover:text-ink"
              }`}
            >
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

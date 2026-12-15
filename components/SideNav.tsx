"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { NAV_ITEMS, isOwnScreen, navOffline, useChosenTab } from "@/components/BottomNav";
import { railSlot } from "@/lib/motion/pill";
import { OfflineSavedLine } from "@/components/household/OfflineSavedLine";

/** The side menu on iPad landscape and laptops (the `wide` variant); the bottom bar takes over below that. */
export function SideNav() {
  const pathname = usePathname();
  const { chosen, choose } = useChosenTab(pathname);
  if (isOwnScreen(pathname)) return null;
  return (
    <nav
      aria-label="Main"
      className="sticky top-4 my-4 ml-4 hidden h-[calc(100dvh-2rem)] w-[232px] shrink-0 flex-col gap-2 rounded-lg bg-surface px-3 py-8 shadow-card wide:flex"
    >
      <div className="px-3 pb-6 font-display text-title text-ink">Basket</div>
      <div className="relative flex flex-col gap-2">
        <span
          aria-hidden="true"
          data-testid="side-pill"
          className="bk-pill-slide absolute top-0 right-0 left-0 h-11 rounded-pill bg-accent"
          style={railSlot(chosen)}
        />
        {NAV_ITEMS.map(({ href, label, icon }, i) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          const lit = i === chosen;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              onClick={(e) => {
                if (navOffline(href)) e.preventDefault();
                else if (!active) choose(href);
              }}
              className={`relative flex min-h-11 items-center gap-3 rounded-pill px-4 text-body no-underline transition-colors duration-[var(--bk-dur-fast)] ease-out bk-press ${
                lit ? "font-bold text-on-accent" : "font-semibold text-ink-soft"
              }`}
            >
              <Icon icon={icon} size={22} />
              {label}
            </Link>
          );
        })}
      </div>
      <div className="mt-auto px-3">
        <OfflineSavedLine testId="offline-saved-side" announce={false} />
      </div>
    </nav>
  );
}

"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui/Icon";
import { NAV_ITEMS, isOwnScreen, navOffline } from "@/components/BottomNav";
import { OfflineSavedLine } from "@/components/household/OfflineSavedLine";

/** The side menu on iPad landscape and laptops (the `wide` variant); the bottom bar takes over below that. */
export function SideNav() {
  const pathname = usePathname();
  if (isOwnScreen(pathname)) return null;
  return (
    <nav
      aria-label="Main"
      className="sticky top-0 hidden h-dvh w-[232px] shrink-0 flex-col gap-2 border-r border-line bg-surface px-4 py-8 wide:flex"
    >
      <div className="px-3 pb-6 font-display text-title text-ink">Basket</div>
      {NAV_ITEMS.map(({ href, label, icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            onClick={(e) => {
              if (navOffline(href)) e.preventDefault();
            }}
            className={`flex min-h-11 items-center gap-3 rounded-md px-3 text-body no-underline bk-press ${
              active ? "bg-ground font-bold text-accent" : "font-semibold text-ink-soft"
            }`}
          >
            <Icon icon={icon} size={22} />
            {label}
          </Link>
        );
      })}
      <div className="mt-auto px-3">
        <OfflineSavedLine testId="offline-saved-side" announce={false} />
      </div>
    </nav>
  );
}

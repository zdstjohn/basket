"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bookmark, Calendar, ListChecks, Users } from "lucide-react";
import { Icon } from "@/components/ui/Icon";

/** The four tabs, shared by the bottom bar (phones, iPad portrait) and the side menu (iPad landscape, laptops). */
export const NAV_ITEMS = [
  { href: "/week", label: "This week", icon: Calendar },
  { href: "/favorites", label: "Favorites", icon: Bookmark },
  { href: "/list", label: "List", icon: ListChecks },
  { href: "/household", label: "Household", icon: Users },
];

/**
 * With no signal a tab tap would ask the server for the next screen and hang; a full page load lets the worker serve
 * the kept copy instead. Returns true when it took over the tap.
 */
export function navOffline(href: string, assign: (url: string) => void = (url) => location.assign(url)): boolean {
  if (typeof navigator === "undefined" || navigator.onLine !== false) return false;
  assign(href);
  return true;
}

// Add a meal, Plan my week, Use it up, the sales and Cook mode are full screens of their own: a close or back button and their own end.
const OWN_SCREENS = ["/week/add", "/week/plan", "/week/use-up", "/week/sales"];
export const isOwnScreen = (pathname: string): boolean =>
  OWN_SCREENS.some((p) => pathname.startsWith(p)) || pathname === "/cook";

export function BottomNav() {
  const pathname = usePathname();
  if (isOwnScreen(pathname)) return null;
  return (
    // Pantry shelf: the tabs float on a cream pill, set on the page colour so nothing scrolls under it.
    <nav
      aria-label="Main"
      className="sticky bottom-0 z-20 mt-auto flex wide:hidden bg-ground px-3 pt-2 pb-[var(--bk-safe-bottom)]"
    >
      <div className="flex w-full gap-1 rounded-pill bg-surface p-1 shadow-card">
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
              className={`flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-pill text-label no-underline transition-colors duration-[var(--bk-dur-fast)] ease-out bk-press ${
                active ? "bg-accent font-bold text-on-accent" : "font-semibold text-ink-soft"
              }`}
            >
              <Icon icon={icon} size={22} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

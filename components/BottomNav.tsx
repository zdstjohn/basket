"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { BookOpen, Calendar, ListChecks, Users } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { ink } from "@/lib/motion/moves";

/** The four tabs, fetched whole ahead of the tap (prefetch) and kept fresh by TabsReady. Shared by the bottom bar (phones, iPad portrait) and the top menu (iPad landscape, laptops). */
export const NAV_ITEMS = [
  { href: "/week", label: "Week", icon: Calendar },
  { href: "/favorites", label: "Recipes", icon: BookOpen },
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

// Add a meal, Plan my week, Use it up, the sales, the family cookbook's own pages and Cook mode are full screens of their own: a close or back button and their own end.
const OWN_SCREENS = ["/week/add", "/week/plan", "/week/use-up", "/week/sales", "/favorites/photograph", "/favorites/recipe", "/favorites/add"];
export const isOwnScreen = (pathname: string): boolean =>
  OWN_SCREENS.some((p) => pathname.startsWith(p)) || pathname === "/cook";

/** Which tab is chosen: the one just tapped (so the mark moves before the next screen arrives), else the current page. */
export function useChosenTab(pathname: string): { chosen: number; choose: (href: string) => void } {
  const [tapped, setTapped] = useState<{ href: string; from: string } | null>(null);
  // A tap counts only until the page changes (or if the tap went nowhere, until the next tap).
  const live = tapped && tapped.from === pathname ? tapped.href : null;
  const at = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const chosen = live ? NAV_ITEMS.findIndex((n) => n.href === live) : NAV_ITEMS.findIndex((n) => at(n.href));
  return { chosen, choose: (href) => setTapped({ href, from: pathname }) };
}

export function BottomNav() {
  const pathname = usePathname();
  const { chosen, choose } = useChosenTab(pathname);
  if (isOwnScreen(pathname)) return null;
  return (
    // Flat and full width, with a hairline over it: the page's words end above it.
    <nav
      aria-label="Main"
      data-bottom-bar
      className="sticky bottom-0 z-20 mt-auto wide:hidden border-t border-line bg-ground px-2 pt-2 pb-[var(--bk-safe-bottom)]"
    >
      <div className="flex w-full">
        {NAV_ITEMS.map(({ href, label, icon }, i) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          const lit = i === chosen;
          return (
            <Link
              key={href}
              href={href}
              prefetch={true}
              aria-current={active ? "page" : undefined}
              onClick={(e) => {
                if (navOffline(href)) e.preventDefault();
                else if (!active) {
                  choose(href);
                  ink(e.currentTarget.querySelector("svg"));
                }
              }}
              className={`flex min-h-[51px] min-w-fit flex-1 flex-col items-center justify-center gap-0.5 rounded-pill text-nav no-underline transition-colors duration-[var(--bk-dur-fast)] ease-out bk-press ${
                lit ? "font-bold text-accent" : "text-ink-soft"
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

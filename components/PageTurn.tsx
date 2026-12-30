"use client";

import { usePathname } from "next/navigation";
import { Component, createRef, useEffect, useState, type ReactNode } from "react";
import { lift, noteBrowserTurn, turn, type Leaf } from "@/lib/motion/page-turn";

/** Around the screen: when the address changes, the old screen turns away over the new one. A class, because only a class
    is told just before the old screen leaves the page. */
class Turning extends Component<{ path: string; children: ReactNode }> {
  private main = createRef<HTMLElement>();

  getSnapshotBeforeUpdate(prev: { path: string }): Leaf | null {
    return prev.path !== this.props.path && this.main.current ? lift(this.main.current, prev.path) : null;
  }

  componentDidUpdate(prev: { path: string }, _state: unknown, leaf: Leaf | null) {
    if (prev.path !== this.props.path && this.main.current) turn(leaf, this.main.current, this.props.path);
  }

  render() {
    return (
      <main ref={this.main} id="page" tabIndex={-1} className="flex flex-1 flex-col">
        {this.props.children}
      </main>
    );
  }
}

/** A tap that has waited this long for its screen gets a line at the top of the page. */
const SLOW_MS = 300;

/** The line that draws while a slow connection fetches the next screen; the old one stays up and usable meanwhile. */
function Waiting({ path }: { path: string }) {
  const [waiting, setWaiting] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== location.origin || a.pathname === location.pathname) return;
      clearTimeout(timer);
      // The screen it was tapped on, not the address when the time is up: that can be the new one a moment before it is drawn.
      const from = location.pathname;
      timer = setTimeout(() => setWaiting(from), SLOW_MS);
    };
    document.addEventListener("click", onClick);
    window.addEventListener("popstate", noteBrowserTurn);
    return () => {
      clearTimeout(timer);
      setWaiting(null); // or it would be there again on the way back to this screen
      document.removeEventListener("click", onClick);
      window.removeEventListener("popstate", noteBrowserTurn);
    };
  }, [path]);
  // Said only of the page it was asked from: once the address changes the line is gone.
  if (waiting !== path) return null;
  return (
    <div role="status" className="bk-waiting">
      <span className="sr-only">Loading</span>
    </div>
  );
}

export function PageTurn({ children }: { children: ReactNode }) {
  const path = usePathname();
  return (
    <>
      <Waiting path={path} />
      <Turning path={path}>{children}</Turning>
    </>
  );
}

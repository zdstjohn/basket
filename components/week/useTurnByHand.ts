"use client";

import { useEffect, useRef } from "react";
import { DUR, prefersReducedMotion } from "@/lib/motion/motion";
import { ease } from "@/lib/motion/moves";
import { leave, turnAt, type Dir } from "@/lib/motion/week-turn";

/** Past this much of the width, or flicked faster than this, the page goes over when the finger lifts. */
const FAR = 0.3;
const FAST = 0.45; // px per ms
const SLOP = 8;

/**
 * Turns the week by its big photo (a phone or an upright iPad): the other week's photo follows the finger across, and
 * letting go either turns the page or puts it back. A finger going up or down still scrolls the page.
 */
export function useTurnByHand(
  hero: React.RefObject<HTMLElement | null>,
  /** Which way the other week lies: 1 when it is next week, -1 when this week is. */
  dir: Dir,
  /** The other week's leading photo, already loaded; null shows the plum page. */
  ahead: () => HTMLImageElement | null,
  onTurn: () => void,
  enabled: boolean,
): void {
  const latest = useRef({ dir, ahead, onTurn });
  useEffect(() => {
    latest.current = { dir, ahead, onTurn };
  });
  useEffect(() => {
    const el = hero.current;
    if (!el || !enabled) return;
    type Drag = { x: number; y: number; p: number; v: number; lastX: number; lastT: number; over: HTMLElement | null; inner: HTMLElement | null; under: HTMLElement | null; edge: boolean };
    let s: Drag | null = null;

    const paint = (d: Drag) => {
      if (d.edge) {
        if (d.under) d.under.style.transform = `translateX(${d.p}px)`;
        return;
      }
      const at = turnAt(d.p, latest.current.dir);
      if (d.over) d.over.style.transform = at.over;
      if (d.inner) d.inner.style.transform = at.overInner;
      if (d.under) d.under.style.transform = at.under;
    };
    const clear = (d: Drag) => {
      d.over?.remove();
      if (d.under) d.under.style.transform = "";
    };
    const start = (e: TouchEvent) => {
      if (s) clear(s);
      s = null;
      if (e.touches.length !== 1 || (e.target as Element | null)?.closest("button, a, label") || prefersReducedMotion()) return;
      const t = e.touches[0];
      s = { x: t.clientX, y: t.clientY, p: 0, v: 0, lastX: t.clientX, lastT: e.timeStamp, over: null, inner: null, under: null, edge: false };
    };
    const slide = (e: TouchEvent) => {
      if (!s || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - s.x;
      if (!s.under) {
        const dy = t.clientY - s.y;
        if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
        if (Math.abs(dy) >= Math.abs(dx)) {
          s = null; // the page scrolls
          return;
        }
        s.under = el.firstElementChild as HTMLElement | null;
        // Toward the far side there is no other week: the photo gives a little and comes back.
        s.edge = Math.sign(dx) === latest.current.dir;
        if (!s.edge) {
          const over = document.createElement("span");
          over.setAttribute("aria-hidden", "true");
          over.className = "bk-over";
          const img = latest.current.ahead();
          if (img) {
            img.className = "bk-photo";
            over.append(img);
          }
          s.under?.after(over);
          s.over = over;
          s.inner = img;
        }
      }
      if (e.cancelable) e.preventDefault();
      const dt = e.timeStamp - s.lastT;
      if (dt > 0) {
        s.v = 0.6 * s.v + (0.4 * (t.clientX - s.lastX)) / dt;
        s.lastX = t.clientX;
        s.lastT = e.timeStamp;
      }
      s.p = s.edge ? dx * 0.12 : Math.max(0, Math.min(1, (-latest.current.dir * dx) / el.clientWidth));
      paint(s);
    };
    const back = (d: Drag) => {
      const o = { duration: DUR.snap, easing: ease("snap") };
      if (d.under) d.under.animate([{ transform: d.under.style.transform }, { transform: "none" }], o);
      const over = d.over;
      if (d.under) d.under.style.transform = "";
      if (over) {
        const at = turnAt(0, latest.current.dir);
        d.inner?.animate([{ transform: d.inner.style.transform }, { transform: at.overInner }], { ...o, fill: "forwards" });
        const a = over.animate([{ transform: over.style.transform }, { transform: at.over }], { ...o, fill: "forwards" });
        a.onfinish = a.oncancel = () => over.remove();
      }
    };
    const end = (e: TouchEvent) => {
      const d = s;
      s = null;
      if (!d?.under) return;
      const v = e.timeStamp - d.lastT > 80 ? 0 : -latest.current.dir * d.v;
      if (d.edge || !(d.p > FAR || v > FAST) || v < -FAST) {
        back(d);
        return;
      }
      leave(latest.current.dir, d.p);
      latest.current.onTurn();
    };
    const cancel = () => {
      if (s?.under) back(s);
      s = null;
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", slide, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", cancel);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", slide);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", cancel);
    };
  }, [hero, enabled]);
}

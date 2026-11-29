import type { CSSProperties } from "react";
import type { Accent } from "@/lib/week/accent";

/**
 * The pin or strip of tape that holds a printed photo to the board. Pure decoration: aria-hidden, absolutely placed
 * on its tile (no layout), never animated on its own. The parent must be positioned.
 */
export function BoardAccent({ accent, wide }: { accent: Accent; wide?: boolean }) {
  const style = { "--bk-tilt": `${accent.tilt}deg`, "--bk-shift": `${accent.shift}px` } as CSSProperties;
  return (
    <span
      aria-hidden="true"
      data-accent={accent.kind}
      style={style}
      className={accent.kind === "pin" ? "bk-pin" : `bk-tape ${wide ? "bk-tape-wide" : ""}`}
    />
  );
}

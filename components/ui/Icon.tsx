import type { LucideIcon } from "lucide-react";

/** The only way an icon is drawn: Lucide, 1.75 stroke unless asked, the surrounding text color. Hidden from readers unless it has a label. */
export function Icon({
  icon: Glyph,
  size = 18,
  stroke = 1.75,
  label,
  className,
}: {
  icon: LucideIcon;
  size?: 16 | 18 | 20 | 22 | 24 | 26;
  /** Heavier than the usual line, for a warning or a check mark. */
  stroke?: 1.75 | 2 | 2.5;
  label?: string;
  className?: string;
}) {
  return (
    <Glyph
      size={size}
      strokeWidth={stroke}
      className={`shrink-0 ${className ?? ""}`}
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
    />
  );
}

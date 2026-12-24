import type { ReactElement } from "react";
import { Check } from "lucide-react";
import { Icon } from "@/components/ui/Icon";
import { Photo } from "@/components/ui/Photo";
import { clockAt, spanWords, taskDetail, type TimelineRow } from "@/lib/cook/together";
import type { CookSnapshot } from "@/lib/cook/store";
import { laneDot } from "@/lib/ui";

const LANE = "relative w-5 shrink-0";

/** The phone's timeline: a line for each dish, thick while your hands are on it, and every dish ending on dinner. */
export function Lanes({
  rows,
  snaps,
  dinner,
  zone,
}: {
  rows: TimelineRow[];
  snaps: CookSnapshot[];
  dinner: number;
  zone: string;
}): ReactElement {
  return (
    <div data-testid="lanes">
      <div aria-hidden="true" className="flex items-center gap-2 pb-3">
        <span className="w-12 shrink-0" />
        <span className="flex shrink-0">
          {snaps.map((s) => (
            <span key={s.mealId} className="w-5 px-px">
              {s.photo ? (
                <Photo src={s.photo.src} name="" crop="thumb" preview={s.photo.preview} width={s.photo.width} className="aspect-square! w-full" />
              ) : (
                <span className="grid aspect-square w-full place-items-center bg-accent font-display text-small text-on-accent">{s.meal.name.charAt(0).toUpperCase()}</span>
              )}
            </span>
          ))}
        </span>
        <span className="text-small text-ink-soft">Thick is you, thin cooks on its own</span>
      </div>
      <ol>
        {rows.map((r) => {
          const t = r.task;
          return (
            <li key={t ? `${t.dish}:${t.index}` : `free:${r.start}`} data-testid={t ? "timeline-step" : "timeline-free"} className="flex gap-2">
              <span className="w-12 shrink-0 text-small text-ink">
                {r.done ? (
                  <>
                    <Icon icon={Check} size={18} />
                    <span className="sr-only">Done</span>
                  </>
                ) : (
                  t && clockAt(r.start, zone)
                )}
              </span>
              <span aria-hidden="true" className="flex shrink-0">
                {r.lanes.map((lane, d) => (
                  <span key={d} className={LANE}>
                    {lane && (
                      <span className={`absolute top-2.5 -bottom-2.5 left-1/2 -translate-x-1/2 bg-accent ${lane === "hands" ? "w-[9px]" : "w-[2.5px]"}`} />
                    )}
                    {t?.dish === d && <span className={`absolute top-[3px] left-1/2 z-[1] -translate-x-1/2 ${laneDot}`} />}
                  </span>
                ))}
              </span>
              <span className="min-w-0 flex-1 pb-3">
                {t ? (
                  <>
                    <span className={`block break-words text-small font-semibold ${r.done ? "text-ink-soft" : "text-ink"}`}>{t.title}</span>
                    <span className="block break-words text-small text-ink-soft">{taskDetail(t, snaps[t.dish].meal.name)}</span>
                  </>
                ) : (
                  <span className="block text-small text-ink-soft">Free for {spanWords(r.minutes)}</span>
                )}
              </span>
            </li>
          );
        })}
        <li className="flex items-center gap-2 text-ink">
          <span className="w-12 shrink-0 font-display text-title">{clockAt(dinner, zone)}</span>
          <span aria-hidden="true" className="relative flex shrink-0 self-stretch">
            {snaps.map((s) => (
              <span key={s.mealId} className={LANE}>
                <span className="absolute top-2.5 bottom-1/2 left-1/2 w-[2.5px] -translate-x-1/2 bg-accent" />
              </span>
            ))}
            <span className="absolute top-1/2 inset-x-0 h-1 -translate-y-1/2 bg-accent" />
          </span>
          <span className="font-display text-title">Dinner</span>
        </li>
      </ol>
    </div>
  );
}

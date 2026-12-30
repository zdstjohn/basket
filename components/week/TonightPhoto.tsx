"use client";

import type { ReactNode, Ref } from "react";
import { plate } from "@/lib/photos/plate";
import { Photo } from "@/components/ui/Photo";
import { coverFont } from "@/lib/week/cover";

/**
 * Tonight (or next week's first dinner), filling the top of a phone from edge to edge, or the whole left page of a laptop: its photo, or a plum
 * cover with the dinner's name when there is no photo (or only one too small to fill it). With no photo at all it is
 * taller, since less stands below it. A photo that turns out too small keeps its size, so nothing moves.
 */
export function TonightPhoto({
  name,
  photo,
  preview,
  width,
  credit,
  cover,
  loading,
  onDemote,
  imgRef,
  children,
  open = null,
  ref,
  onTouch,
}: {
  /** The dinner, or null on a night with nothing planned. */
  name: string | null;
  photo: string | null;
  preview?: string | null;
  width?: number | null;
  /** Who took a photo that came with a recipe. */
  credit?: string | null;
  /** Show the plum cover rather than the photo. */
  cover: boolean;
  /** The week has not arrived: a quiet block of the same size, so nothing moves. */
  loading: boolean;
  onDemote: () => void;
  imgRef?: Ref<HTMLImageElement>;
  /** A whole week with nothing on it yet: these words on the plum cover, in place of "Nothing planned tonight". */
  open?: string | null;
  /** The round buttons over it (a phone). */
  children?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  /** A finger has landed on it: the time to get the other week's photo ready. */
  onTouch?: () => void;
}) {
  const words = name ?? open ?? "Nothing planned tonight";
  const stands = plate(cover ? null : width);
  return (
    <div
      ref={ref}
      onTouchStart={onTouch}
      data-testid="tonight-photo"
      className={`relative touch-pan-y ${!loading && !photo ? "h-[calc(100svh-27.625rem-var(--bk-safe-bottom))]" : "h-[calc(100svh-32.625rem-var(--bk-safe-bottom))]"} max-h-[56svh] ${cover ? "min-h-[max(260px,min(52vw+4.25rem,56svh))]" : "min-h-[260px]"} w-full overflow-hidden [container-type:size] md:[--bk-cover-u:min(1cqw,6.9px)] wide:[--bk-cover-u:1cqw] wide:[--bk-cover-air:3.5rem] ${stands.className}`}
    >
      {loading ? (
        <div aria-hidden="true" className="bk-skeleton absolute inset-0" />
      ) : cover ? (
        <div
          data-photo-state="fallback"
          className={`absolute inset-0 flex items-end pl-[var(--bk-safe-left)] pr-[var(--bk-safe-right)] pb-4 wide:px-8 wide:pb-8 ${name || open ? "bg-accent text-on-accent" : "bg-surface text-ink"}`}
        >
          <h2
            data-testid="tonight-name"
            className="bk-cover min-w-0 max-w-full"
            style={{ fontSize: coverFont(words) }}
          >
            {words}
          </h2>
        </div>
      ) : (
        <Photo
          src={photo}
          name={words}
          crop="hero"
          preview={preview}
          width={width}
          priority
          hint={false}
          onDemote={onDemote}
          onFallback={onDemote}
          imgRef={imgRef}
          className="absolute! inset-0 aspect-auto!"
        />
      )}
      {credit && !cover && !loading && (
        <p data-on-photo className="absolute bottom-0 right-0 rounded-tl-md bg-[rgb(var(--bk-scrim)/0.7)] px-2 py-1 text-label text-on-photo">
          Photo: {credit}
        </p>
      )}
      {children && <div className="absolute right-[var(--bk-safe-right)] top-[calc(var(--bk-safe-top)+0.5rem)] flex gap-2">{children}</div>}
    </div>
  );
}

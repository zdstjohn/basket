"use client";

import type { ReactNode, Ref } from "react";
import { Photo } from "@/components/ui/Photo";
import { coverSize } from "@/lib/week/cover";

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
  coverIsHeading,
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
  /** On a phone the cover's words are the dinner's heading; a laptop names tonight in its row instead. */
  coverIsHeading: boolean;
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
  const Words = coverIsHeading ? "h2" : "p";
  return (
    <div
      ref={ref}
      onTouchStart={onTouch}
      data-testid="tonight-photo"
      className={`relative touch-pan-y ${!loading && !photo ? "h-[calc(100svh-27.625rem-var(--bk-safe-bottom))]" : "h-[calc(100svh-32.625rem-var(--bk-safe-bottom))]"} max-h-[56svh] min-h-[260px] w-full overflow-hidden [container-type:inline-size] wide:fixed wide:inset-y-0 wide:left-0 wide:h-auto wide:max-h-none wide:w-[47vw]`}
    >
      {loading ? (
        <div aria-hidden="true" className="bk-skeleton absolute inset-0" />
      ) : cover ? (
        <div
          data-photo-state="fallback"
          className={`absolute inset-0 flex items-end px-4 pb-4 wide:px-8 wide:pb-8 ${name || open ? "bg-accent text-on-accent" : "bg-surface text-ink"}`}
        >
          <Words
            aria-hidden={coverIsHeading ? undefined : true}
            data-testid="tonight-name"
            className="bk-cover min-w-0 max-w-full"
            style={{ fontSize: `${coverSize(words)}cqw` }}
          >
            {words}
          </Words>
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
      {children && <div className="absolute right-4 top-[calc(var(--bk-safe-top)+0.5rem)] flex gap-2">{children}</div>}
    </div>
  );
}

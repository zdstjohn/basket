import type { CSSProperties } from "react";

/**
 * The left page of a laptop is a page of a cookbook: the photo across its top, in the shape food photos are taken in, and
 * the words under it. The photo is never stretched to fill the height of the screen, which would blow it up to several
 * times its size. These classes do nothing on phones, where the photo keeps the shape its screen gives it.
 */
export const leftPage =
  "wide:fixed wide:inset-y-0 wide:left-0 wide:flex wide:w-[47vw] wide:flex-col wide:overflow-y-auto wide:border-r wide:border-line wide:bg-ground";

/** A photo with fewer pixels across than this does not fill the page on a large monitor. */
const FILLS = 900;

/** Measured, and too small for a big page. 0 is a photo that could not be read. */
export const isSmall = (width: number | null | undefined): boolean => !!width && width < FILLS;

/** The words under the photo, no wider than a small one. */
export const underPlate =
  "wide:mx-auto wide:w-full wide:max-w-[calc(var(--bk-own,100vw)+2*var(--bk-gutter))] wide:px-[var(--bk-gutter)] wide:pt-6 wide:pb-12";

/**
 * How the photo stands on the left page: edge to edge, or when it is small, in the middle of the page with the same margin above
 * it as beside it, and never larger than it is. `className` goes on the photo's frame and `page` on the page around it, which tells the words how wide it is.
 */
export function plate(width: number | null | undefined): { className: string; page?: CSSProperties } {
  const shape = "wide:h-auto wide:min-h-0 wide:max-h-[58svh] wide:shrink-0";
  if (!isSmall(width)) return { className: `${shape} wide:aspect-[3/2]` };
  return {
    className: `${shape} wide:aspect-[8/5] wide:mx-auto wide:mt-[max(var(--bk-gutter),calc((47vw-var(--bk-own))/2))] wide:w-[calc(100%-2*var(--bk-gutter))] wide:max-w-[var(--bk-own)] wide:rounded-md`,
    page: { "--bk-own": `${width}px` } as CSSProperties,
  };
}

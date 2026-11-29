/**
 * iPhone launch images: one per screen size (device pixels, all at 3x) and look. scripts/icons/splash.mjs draws the
 * same sizes into public/splash; tests/unit/splash.test.ts checks every image named here is there and nothing else is.
 */
export const SPLASH_SIZES = [
  [1206, 2622],
  [1320, 2868],
  [1179, 2556],
  [1290, 2796],
  [1170, 2532],
] as const;

export const startupImage = (["light", "dark"] as const).flatMap((look) =>
  SPLASH_SIZES.map(([w, h]) => ({
    url: `/splash/${look}-${w}x${h}.png`,
    media: `(device-width: ${w / 3}px) and (device-height: ${h / 3}px) and (-webkit-device-pixel-ratio: 3) and (prefers-color-scheme: ${look})`,
  })),
);

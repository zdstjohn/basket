import type { Day } from '@/lib/domain/weeks';

/** What holds a planned day's printed photo to the board: a push pin, or a strip of washi tape at a tilt. */
export interface Accent {
  kind: 'pin' | 'tape';
  /** Degrees; 0 for a pin. */
  tilt: number;
  /** Pixels from the tile's center, so neighbours never line up. */
  shift: number;
}

// Fixed per weekday, so a dinner's tile looks the same on every load and on both phones. Pins and tape alternate
// through the week, so two tiles side by side are rarely held the same way.
const ACCENTS: Record<Day, Accent> = {
  sun: { kind: 'tape', tilt: -4, shift: -10 },
  mon: { kind: 'pin', tilt: 0, shift: 18 },
  tue: { kind: 'tape', tilt: 3, shift: 8 },
  wed: { kind: 'pin', tilt: 0, shift: -14 },
  thu: { kind: 'tape', tilt: -2, shift: -6 },
  fri: { kind: 'pin', tilt: 0, shift: 12 },
  sat: { kind: 'tape', tilt: 4, shift: 10 },
};

export const accentFor = (day: Day): Accent => ACCENTS[day];

/** Tonight's hero carries one strip of tape, left of center, nearly level. */
export const HERO_TAPE: Accent = { kind: 'tape', tilt: -2, shift: -72 };

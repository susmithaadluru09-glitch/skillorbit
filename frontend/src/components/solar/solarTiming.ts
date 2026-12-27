export const SUN_Y = 9.2;
export const LEVEL_SPACING = 4.6;
export const FIRST_LEVEL_Y = 2.6;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

export function getLevelY(levelIndex: number): number {
  return FIRST_LEVEL_Y - levelIndex * LEVEL_SPACING;
}

/**
 * Turns raw scroll (0..1) into a position along the descent: 0 = sun, 1..N = skills, N+1 = target role.
 * Every stop has a short plateau so its text can be read before the next drop starts.
 */
export function computeBeatPhase(scrollProgress: number, stepCount: number) {
  const totalBeats = stepCount + 1;
  const scaled = clamp(scrollProgress, 0, 1) * totalBeats;
  const idx = Math.min(totalBeats - 1, Math.floor(scaled));
  const beatFloat = idx + smooth(clamp((scaled - idx - 0.12) / 0.64, 0, 1));
  return { beatFloat, activeBeat: Math.min(totalBeats, Math.round(beatFloat)) };
}

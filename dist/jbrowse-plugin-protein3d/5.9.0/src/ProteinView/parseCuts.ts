/** The ascending cuts typed as `-1.328, -0.748`; undefined if they are not. */
export function parseCuts(text: string): number[] | undefined {
  const cuts = text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map(Number)
  return cuts.length > 0 &&
    cuts.every((c, i) => Number.isFinite(c) && (i === 0 || c > cuts[i - 1]!))
    ? cuts
    : undefined
}

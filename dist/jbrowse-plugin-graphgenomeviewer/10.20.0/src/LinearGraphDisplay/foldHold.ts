// A held cut is folded anew once the view wants twice its fold or half it
const FOLD_RELEASE = 2
const FOLD_SLACK = 0.01

// Whether a cut whose fold was asked for `heldWantBp` still serves a view that
// wants `wantBp`: under twice it and over half. The want before rounding, so a
// fold rounded up does not hold one step longer; one under 1 bp counts as 1 bp
export function foldServes(heldWantBp: number | undefined, wantBp: number) {
  return (
    heldWantBp !== undefined &&
    wantBp < FOLD_RELEASE * Math.max(heldWantBp, 1) * (1 - FOLD_SLACK) &&
    wantBp > (heldWantBp / FOLD_RELEASE) * (1 + FOLD_SLACK)
  )
}

export function unknownWant(): number | undefined {
  return undefined
}

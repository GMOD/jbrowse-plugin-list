import type { Mat4 } from 'molstar/lib/mol-math/linear-algebra'
import type { MinimizeRmsd as MinimizeRmsdType } from 'molstar/lib/mol-math/linear-algebra/3d/minimize-rmsd'
import type { Vec3 as Vec3Type } from 'molstar/lib/mol-math/linear-algebra/3d/vec3'

export interface Position {
  x: number
  y: number
  z: number
}

/** a residue of the pivot and the mobile residue aligned to the same
 * transcript position; a run of pairs is a run of the transcript */
export interface PositionPair {
  a: Position
  b: Position
}

export interface CoreFitDeps {
  MinimizeRmsd: typeof MinimizeRmsdType
  Vec3: typeof Vec3Type
}

/** Pairs this close once placed are the core a report counts. */
export const CORE_CUTOFF = 3

const MAX_ITERATIONS = 20
const MIN_SEED = 4
/** windows of one length tried at most, spread evenly: 2000 pairs fit in
 * about 0.2 s rather than 3 */
const MAX_STARTS = 100
/** cutoffs, in Å, that tighten the best placement once the search is done */
const TIGHTEN = [4, 3, 2]

/** TM-score's distance scale for `n` aligned residues. */
function tmD0(n: number) {
  return n > 21 ? 1.24 * Math.cbrt(n - 15) - 1.8 : 0.5
}

interface Sides {
  ax: Float64Array
  ay: Float64Array
  az: Float64Array
  bx: Float64Array
  by: Float64Array
  bz: Float64Array
}

function sides(pairs: readonly PositionPair[]): Sides {
  const n = pairs.length
  const s = {
    ax: new Float64Array(n),
    ay: new Float64Array(n),
    az: new Float64Array(n),
    bx: new Float64Array(n),
    by: new Float64Array(n),
    bz: new Float64Array(n),
  }
  pairs.forEach(({ a, b }, i) => {
    s.ax[i] = a.x
    s.ay[i] = a.y
    s.az[i] = a.z
    s.bx[i] = b.x
    s.by[i] = b.y
    s.bz[i] = b.z
  })
  return s
}

// the fit of the pairs at `indices`, gathered into the scratch `buffer`
function kabsch(
  { MinimizeRmsd }: CoreFitDeps,
  all: Sides,
  buffer: Sides,
  indices: Int32Array,
) {
  indices.forEach((j, i) => {
    buffer.ax[i] = all.ax[j] ?? 0
    buffer.ay[i] = all.ay[j] ?? 0
    buffer.az[i] = all.az[j] ?? 0
    buffer.bx[i] = all.bx[j] ?? 0
    buffer.by[i] = all.by[j] ?? 0
    buffer.bz[i] = all.bz[j] ?? 0
  })
  return MinimizeRmsd.compute({
    a: { x: buffer.ax, y: buffer.ay, z: buffer.az },
    b: { x: buffer.bx, y: buffer.by, z: buffer.bz },
    length: indices.length,
  }).bTransform
}

function distances(
  { Vec3 }: CoreFitDeps,
  s: Sides,
  transform: Mat4,
  into: Float64Array,
) {
  const a = Vec3()
  const b = Vec3()
  for (let i = 0; i < into.length; i++) {
    Vec3.set(a, s.ax[i] ?? 0, s.ay[i] ?? 0, s.az[i] ?? 0)
    Vec3.set(b, s.bx[i] ?? 0, s.by[i] ?? 0, s.bz[i] ?? 0)
    into[i] = Vec3.distance(a, Vec3.transformMat4(b, b, transform))
  }
  return into
}

// FNV-1a over a selection's indices: a collision only ends a climb early
function hash(indices: Int32Array) {
  let h = 0x811c9dc5
  for (const i of indices) {
    h = Math.imul(h ^ i, 0x01000193)
  }
  return h >>> 0
}

function rmsd(ds: readonly number[]) {
  return ds.length
    ? Math.sqrt(ds.reduce((sum, d) => sum + d * d, 0) / ds.length)
    : 0
}

/**
 * How far apart the pairs sit once `transform` moves `b`: over all of them,
 * and over the core within `CORE_CUTOFF`.
 */
export function placedPairs(
  deps: CoreFitDeps,
  pairs: readonly PositionPair[],
  transform: Mat4,
) {
  const ds = [
    ...distances(deps, sides(pairs), transform, new Float64Array(pairs.length)),
  ]
  const core = ds.filter(d => d < CORE_CUTOFF)
  return { rmsd: rmsd(ds), core: { count: core.length, rmsd: rmsd(core) } }
}

/**
 * Where `b` goes to lie on `a`: on the rigid core of their pairs, found the
 * way TM-score finds it. From windows of consecutive pairs, each length half
 * the last down to four, it fits, keeps the pairs within a search cutoff,
 * refits on them until the set settles, and keeps the placement whose
 * TM-score over all the pairs is highest; then it tightens that placement
 * with smaller cutoffs. A plain fit on every pair splits the difference
 * between the domains of a hinge-moving protein, and a disordered tail drags
 * it; this one lays the largest rigid part residue on residue and lets the
 * rest fall where it does.
 *
 * Needs at least three pairs.
 */
export function coreFit(deps: CoreFitDeps, pairs: readonly PositionPair[]) {
  const n = pairs.length
  const d0 = tmD0(n)
  const search = Math.min(Math.max(d0, 4.5), 8)
  const all = sides(pairs)
  const buffer = sides(pairs)
  const ds = new Float64Array(n)
  const within = new Int32Array(n)
  const fit = (indices: Int32Array) => kabsch(deps, all, buffer, indices)

  // a fit on a set of pairs leads wherever it led the last time, so a climb
  // that reaches a set already fitted stops there
  const fitted = new Set<string>()
  let best = { transform: fit(within.map((_, i) => i)), tmScore: -1 }
  const climb = (from: Mat4, cutoff: number) => {
    let transform = from
    for (let i = 0; i < MAX_ITERATIONS; i++) {
      distances(deps, all, transform, ds)
      let tmScore = 0
      for (const d of ds) {
        tmScore += 1 / (1 + (d / d0) ** 2) / n
      }
      if (tmScore > best.tmScore) {
        best = { transform, tmScore }
      }
      // the cutoff widens until three pairs are within it, enough to fit,
      // and gives up on a placement no pair is near
      let count = 0
      for (let d = cutoff; count < Math.min(3, n) && d < 100; d += 0.5) {
        count = 0
        ds.forEach((x, j) => {
          if (x < d) {
            within[count++] = j
          }
        })
      }
      const selected = within.subarray(0, count)
      const key = `${cutoff} ${count} ${hash(selected)}`
      if (fitted.has(key)) {
        break
      }
      fitted.add(key)
      transform = fit(selected)
    }
  }

  const lengths = [n]
  for (let w = Math.floor(n / 2); w >= MIN_SEED; w = Math.floor(w / 2)) {
    lengths.push(w)
  }
  const seed = new Int32Array(n)
  for (const w of lengths) {
    const step = Math.max(1, Math.ceil((n - w + 1) / MAX_STARTS))
    for (let start = 0; start + w <= n; start += step) {
      for (let i = 0; i < w; i++) {
        seed[i] = start + i
      }
      climb(fit(seed.subarray(0, w)), search)
    }
  }
  for (const cutoff of TIGHTEN) {
    climb(best.transform, cutoff)
  }
  return best
}

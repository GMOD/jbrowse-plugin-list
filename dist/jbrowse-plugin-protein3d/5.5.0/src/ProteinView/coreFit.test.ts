import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra'
import { MinimizeRmsd } from 'molstar/lib/mol-math/linear-algebra/3d/minimize-rmsd'
import { expect, test } from 'vitest'

import { ADK_CLOSED_1AKE, ADK_OPEN_4AKE } from '../test_data/adenylateKinase'
import { CORE_CUTOFF, coreFit, placedPairs } from './coreFit'
import { inSuperposeOn } from './superposeOn'

import type { PositionPair } from './coreFit'
import type { ResidueRanges } from 'p2s_mapper'

const deps = { MinimizeRmsd, Vec3 }

const point = ([x, y, z]: readonly [number, number, number]) => ({ x, y, z })

function pairsOf(
  a: readonly (readonly [number, number, number])[],
  b: readonly (readonly [number, number, number])[],
): PositionPair[] {
  return a.flatMap((p, i) => {
    const q = b[i]
    return q ? [{ a: point(p), b: point(q) }] : []
  })
}

function plainFit(pairs: readonly PositionPair[]) {
  const side = (
    pick: (p: PositionPair) => { x: number; y: number; z: number },
  ) => ({
    x: pairs.map(p => pick(p).x),
    y: pairs.map(p => pick(p).y),
    z: pairs.map(p => pick(p).z),
  })
  return MinimizeRmsd.compute({ a: side(p => p.a), b: side(p => p.b) })
    .bTransform
}

// the closed adenylate kinase on the open one: a fit on every pair splits the
// difference between the domains and lays 59 residues within 3 Å; the core
// fit lays the CORE domain and more, as TM-align does (129 at 1.41 Å)
test('a hinge-moving protein lies on its rigid core', () => {
  const pairs = pairsOf(ADK_OPEN_4AKE, ADK_CLOSED_1AKE)
  const { transform, tmScore } = coreFit(deps, pairs)
  const core = placedPairs(deps, pairs, transform)
  expect(tmScore).toBeGreaterThan(0.68)
  expect(core.core.count).toBeGreaterThan(120)
  expect(core.core.rmsd).toBeLessThan(1.6)
  expect(core.rmsd).toBeGreaterThan(7)
  const plain = placedPairs(deps, pairs, plainFit(pairs))
  expect(plain.core.count).toBeLessThan(70)
})

// a copy of the open structure moved rigidly, but with its last 20 residues
// swung 20 Å away, as NRAS's disordered tail is in a complex model
test('a tail that moved does not drag the rest', () => {
  const motion = Mat4.fromRotation(Mat4(), 0.9, Vec3.create(1, 2, 3))
  Mat4.setTranslation(motion, Vec3.create(30, -12, 5))
  const n = ADK_OPEN_4AKE.length
  const pairs = ADK_OPEN_4AKE.map((p, i) => {
    const b = Vec3.create(p[0] + (i >= n - 20 ? 20 : 0), p[1], p[2])
    const [x = 0, y = 0, z = 0] = Vec3.transformMat4(b, b, motion)
    return { a: point(p), b: { x, y, z } }
  })
  const { transform } = coreFit(deps, pairs)
  const placed = placedPairs(deps, pairs, transform)
  expect(placed.core).toEqual({ count: n - 20, rmsd: expect.any(Number) })
  expect(placed.core.rmsd).toBeLessThan(0.01)
  const plain = placedPairs(deps, pairs, plainFit(pairs))
  expect(plain.core.count).toBeLessThan(n - 20)
})

test('the core counts the pairs within the cutoff as placed', () => {
  const pairs = [0, 1, 2, 3].map(i => ({
    a: { x: i * 3.8, y: 0, z: 0 },
    b: { x: i * 3.8, y: i === 3 ? CORE_CUTOFF + 1 : 0, z: 0 },
  }))
  expect(placedPairs(deps, pairs, Mat4.identity())).toEqual({
    rmsd: (CORE_CUTOFF + 1) / 2,
    core: { count: 3, rmsd: 0 },
  })
})

// superposeOn's restriction on the same pairs: each residue's transcript
// position is its index, so the domains are E. coli adenylate kinase's own
// residues. The whole-chain core is the CORE domain, which the LID and NMP
// domains swing shut over; a fit on either of those lays it residue on residue
// where the whole-chain core leaves it 10 to 15 Å off
test('a fit on one domain lays that domain, not the rigid core', () => {
  const pairs = pairsOf(ADK_OPEN_4AKE, ADK_CLOSED_1AKE)
  const within = (transcriptResidues: ResidueRanges) =>
    pairs.filter((_, i) => inSuperposeOn({ transcriptResidues }, i))
  const whole = coreFit(deps, pairs).transform

  const lid = within({ start: 118, end: 160 })
  expect(lid).toHaveLength(43)
  const onLid = placedPairs(deps, lid, coreFit(deps, lid).transform)
  expect(onLid.rmsd).toBeLessThan(1)
  expect(onLid.core.count).toBe(43)
  expect(placedPairs(deps, lid, whole).rmsd).toBeGreaterThan(12)

  const nmp = within({ start: 30, end: 67 })
  const onNmp = placedPairs(deps, nmp, coreFit(deps, nmp).transform)
  expect(onNmp.core.count).toBeGreaterThan(30)
  expect(onNmp.core.rmsd).toBeLessThan(1.5)
  expect(placedPairs(deps, nmp, whole).core.count).toBeLessThan(5)

  // the CORE domain is what the whole-chain fit found, so fitting on it
  // alone lays it no better
  const core = within([
    { start: 1, end: 29 },
    { start: 68, end: 117 },
    { start: 161, end: 214 },
  ])
  const onCore = placedPairs(deps, core, coreFit(deps, core).transform)
  const coreByWhole = placedPairs(deps, core, whole)
  expect(Math.abs(onCore.rmsd - coreByWhole.rmsd)).toBeLessThan(0.2)
  expect(onCore.core.count).toBeGreaterThan(120)
})

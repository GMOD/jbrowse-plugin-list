import { expect, test } from 'vitest'

import { toStructure } from '../test_data/positionLookups'
import { residueValuesStatus, siteValuesStatus } from './residueValuesStatus'
import { saysNoValue } from './variantEffects'

const byPosition = (values: Record<number, number | string>) =>
  new Map(Object.entries(values).map(([k, v]) => [Number(k) - 1, v]))

const entity = { entityId: '1', seqIds: [1, 2, 3, 4] }

test('places the values through the transcript to structure map', () => {
  const status = residueValuesStatus({
    values: byPosition({ 1: 10, 2: 20, 3: 30 }),
    entity,
    transcriptToStructure: toStructure({ 0: 0, 1: 1, 2: 3 }),
  })
  expect(status.placed?.entityId).toBe('1')
  expect([...status.placed!.byLabelSeqId]).toEqual([
    [1, 10],
    [2, 20],
    [4, 30],
  ])
})

test('gives every residue of the entity the session gives no value the fallback', () => {
  const status = residueValuesStatus({
    values: byPosition({ 1: 'a', 3: 'b' }),
    fallback: 'rest',
    entity,
    transcriptToStructure: toStructure({ 0: 0, 1: 1, 2: 3 }),
  })
  expect([...status.placed!.byLabelSeqId]).toEqual([
    [1, 'a'],
    [2, 'rest'],
    [3, 'rest'],
    [4, 'b'],
  ])
})

test('gives every residue the fallback and still says so when no value lands', () => {
  const status = residueValuesStatus({
    values: byPosition({ 90: 1 }),
    fallback: 0,
    entity,
    transcriptToStructure: toStructure({ 0: 0 }),
  })
  expect(status.message).toBe(
    "None of the values fall on this structure's residues",
  )
  expect([...status.placed!.byLabelSeqId.values()]).toEqual([0, 0, 0, 0])
})

test('waits for the alignment without a message', () => {
  expect(
    residueValuesStatus({
      values: byPosition({ 1: 1 }),
      entity,
      transcriptToStructure: undefined,
    }),
  ).toEqual({})
})

test('says why when the alignment will not come, and still waits otherwise', () => {
  expect(
    residueValuesStatus({
      values: byPosition({ 1: 1 }),
      alignmentFailure: 'This structure has no chain to align',
      entity,
      transcriptToStructure: undefined,
    }),
  ).toEqual({ message: 'This structure has no chain to align' })
  expect(
    residueValuesStatus({
      values: byPosition({ 1: 1 }),
      alignmentFailure: 'late',
      entity,
      transcriptToStructure: toStructure({ 0: 0 }),
    }).placed?.byLabelSeqId.size,
  ).toBe(1)
})

test('says so when no value lands on the structure', () => {
  expect(
    residueValuesStatus({
      values: byPosition({ 90: 1 }),
      entity,
      transcriptToStructure: toStructure({ 0: 0 }),
    }).message,
  ).toMatch(/None of the values/)
})

test('says there are no values when the session gives none, whatever the alignment', () => {
  const values = new Map<number, number | string>()
  expect(
    residueValuesStatus({
      values,
      entity,
      transcriptToStructure: toStructure({ 0: 0 }),
    }).message,
  ).toBe('No values to color the residues by')
  expect(
    residueValuesStatus({
      values,
      entity: undefined,
      transcriptToStructure: undefined,
    }).message,
  ).toBe('No values to color the residues by')
})

test('says there are no values, and still fills the fallback, when the session gives none', () => {
  const status = residueValuesStatus({
    values: new Map(),
    fallback: 0,
    entity,
    transcriptToStructure: toStructure({ 0: 0 }),
  })
  expect(status.message).toBe('No values to color the residues by')
  expect([...status.placed!.byLabelSeqId.values()]).toEqual([0, 0, 0, 0])
})

const sites = new Map([
  ['A:1', true],
  ['A:2', true],
  ['B:1', true],
  ['A:301', false],
])

test('places values keyed by site on the residues the structure has, copies apart', () => {
  const status = siteValuesStatus({
    values: new Map([
      ['A:1', 'contact'],
      ['B:1', 'other'],
      ['A:999', 'nowhere'],
    ]),
    given: true,
    sites,
  })
  expect([...status.placed!.bySite]).toEqual([
    ['A:1', 'contact'],
    ['B:1', 'other'],
  ])
  expect(status.message).toBeUndefined()
})

test("a default by site goes to every polymer's residue the values leave out, and to no ligand", () => {
  const status = siteValuesStatus({
    values: new Map([['B:1', 'contact']]),
    fallback: 'rest',
    given: true,
    sites,
  })
  expect(Object.fromEntries(status.placed!.bySite)).toEqual({
    'A:1': 'rest',
    'A:2': 'rest',
    'B:1': 'contact',
  })
})

test('values by site wait for the structure, say when none land, and stay quiet where the rows name another structure', () => {
  const none = new Map<string, number>()
  expect(
    siteValuesStatus({
      values: new Map([['A:1', 1]]),
      given: true,
      sites: undefined,
    }),
  ).toEqual({})
  const nowhere = siteValuesStatus({
    values: new Map([['Z:1', 1]]),
    given: true,
    sites,
  })
  expect(nowhere.message).toBe(
    "None of the values fall on this structure's residues",
  )
  expect([nowhere.quiet, saysNoValue(nowhere.placed)]).toEqual([false, false])
  const elsewhere = siteValuesStatus({ values: none, given: true, sites })
  expect(elsewhere.message).toBeUndefined()
  expect(elsewhere.placed?.bySite.size).toBe(0)
  expect([elsewhere.quiet, saysNoValue(elsewhere.placed)]).toEqual([true, true])
  // the residues still take the scale's `invalid`, as the key says they do
  expect(siteValuesStatus({ values: none, given: false, sites })).toEqual({
    placed: { bySite: new Map() },
    message: 'No values to color the residues by',
  })
})

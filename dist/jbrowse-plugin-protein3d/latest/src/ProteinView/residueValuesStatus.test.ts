import { expect, test } from 'vitest'

import { toStructure } from '../test_data/positionLookups'
import { residueValuesStatus } from './residueValuesStatus'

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

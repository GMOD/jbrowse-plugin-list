import { expect, test } from 'vitest'

import {
  inSuperposeOn,
  isSuperposeOn,
  superposeOnKey,
  superposeOnProblems,
  superposeOnText,
} from './superposeOn'

test('a region is 1-based inclusive transcript residues', () => {
  const on = { transcriptResidues: { start: 118, end: 160 } }
  expect(inSuperposeOn(on, 116)).toBe(false)
  expect(inSuperposeOn(on, 117)).toBe(true)
  expect(inSuperposeOn(on, 159)).toBe(true)
  expect(inSuperposeOn(on, 160)).toBe(false)
  expect(superposeOnText(on)).toBe('transcript residues 118–160')
  expect(
    superposeOnText({
      transcriptResidues: [
        { start: 1, end: 29 },
        { start: 68, end: 68 },
      ],
    }),
  ).toBe('transcript residues 1–29, 68')
  expect(
    superposeOnText({ transcriptResidues: { start: 248, end: 248 } }),
  ).toBe('transcript residue 248')
})

test('one range and a list of it key the same', () => {
  expect(superposeOnKey({ transcriptResidues: { start: 1, end: 9 } })).toBe(
    superposeOnKey({ transcriptResidues: [{ start: 1, end: 9 }] }),
  )
  expect(superposeOnKey(undefined)).toBeUndefined()
})

test('a region that does not read is refused by name', () => {
  expect(superposeOnProblems(undefined)).toEqual([])
  expect(isSuperposeOn({ transcriptResidues: { start: 1, end: 9 } })).toBe(true)
  expect(superposeOnProblems({ start: 1, end: 9 })).toEqual([
    'superposeOn takes transcriptResidues, not start, end',
    'superposeOn needs transcriptResidues',
  ])
  expect(superposeOnProblems('118-160')).toEqual([
    'superposeOn is { transcriptResidues }',
  ])
  expect(superposeOnProblems({ transcriptResidues: [] })).toEqual([
    'superposeOn.transcriptResidues is { start, end } numbers or a non-empty array of them',
  ])
  expect(
    superposeOnProblems({
      transcriptResidues: [
        { start: 0, end: 9 },
        { start: 9, end: 4 },
        { start: 1.5, end: 4 },
        { start: '1', end: 4 },
      ],
    }),
  ).toEqual([
    'superposeOn.transcriptResidues[0].start is a 1-based transcript residue, not 0',
    'superposeOn.transcriptResidues[1] ends before it starts (9–4)',
    'superposeOn.transcriptResidues[2] is not whole residue numbers (1.5–4)',
    'superposeOn.transcriptResidues[3] is not { start, end } numbers',
  ])
})

import { expect, test } from 'vitest'

import {
  checkResidueQuery,
  parseResidueQuery,
  queryPositions,
  residueQueryTarget,
} from './residueQuery'

import type { Entity } from 'p2s_mapper'

// a construct whose label ids run 1..4, numbered by its authors from 247
const CONSTRUCT: Entity = {
  entityId: '1',
  seq: 'MRKA',
  seqIds: [1, 2, 3, 4],
  authSeqIds: [247, 248, 249, 250],
  chains: ['A', 'B'],
}

function problemOf(text: string) {
  const checked = checkResidueQuery(text, CONSTRUCT)
  return 'problem' in checked ? checked.problem : undefined
}

test('reads a residue, a lettered residue, a chain and a range', () => {
  expect(parseResidueQuery(' 248 ')).toEqual({
    chain: undefined,
    start: { letter: undefined, number: 248 },
    end: { letter: undefined, number: 248 },
  })
  expect(parseResidueQuery('r248')).toMatchObject({
    start: { letter: 'R', number: 248 },
  })
  expect(parseResidueQuery('A:248')).toMatchObject({ chain: 'A' })
  expect(parseResidueQuery('A: 248')).toMatchObject({
    chain: 'A',
    start: { number: 248 },
  })
  expect(parseResidueQuery('A:R248 - K249')).toEqual({
    chain: 'A',
    start: { letter: 'R', number: 248 },
    end: { letter: 'K', number: 249 },
  })
  expect(parseResidueQuery('-3--1')).toMatchObject({
    start: { number: -3 },
    end: { number: -1 },
  })
})

test('reads nothing from text that names no residue', () => {
  expect(parseResidueQuery('')).toBeUndefined()
  expect(parseResidueQuery('Arg248')).toBeUndefined()
  expect(parseResidueQuery('248-')).toBeUndefined()
  expect(parseResidueQuery('82AB')).toBeUndefined()
})

test('a residue the mapped entity holds comes back as its query', () => {
  expect(checkResidueQuery('B:R248-A250', CONSTRUCT)).toEqual({
    query: {
      chain: 'B',
      start: { letter: 'R', number: 248 },
      end: { letter: 'A', number: 250 },
    },
  })
  expect(problemOf('248')).toBeUndefined()
  expect(problemOf('240-248')).toBeUndefined()
})

test('names what is wrong with a residue the entity does not hold', () => {
  expect(problemOf('Arg248')).toBe(
    'Type a residue number such as 248, R248, A:248 or 245-250',
  )
  expect(checkResidueQuery('248', undefined)).toEqual({
    problem: 'The structure has not loaded',
  })
  expect(problemOf('250-248')).toBe('250-248 ends before it starts')
  expect(problemOf('C:248')).toBe(
    'Chain C is not a chain of the mapped entity (A, B)',
  )
  expect(problemOf('H175')).toBe('No residue numbered H175 in this structure')
  expect(problemOf('H248')).toBe('Residue 248 is R248, not H248')
})

// Kabat numbering: 99, 100, 100A, 100B, 101
const HEAVY: Entity = {
  entityId: '1',
  seq: 'GYCDW',
  seqIds: [1, 2, 3, 4, 5],
  authSeqIds: [99, 100, 100, 100, 101],
  authInsCodes: ['', '', 'A', 'B', ''],
  chains: ['H'],
}

function heavyProblem(text: string) {
  const checked = checkResidueQuery(text, HEAVY)
  return 'problem' in checked ? checked.problem : undefined
}

test('reads an insertion code after the number', () => {
  expect(parseResidueQuery('82a')).toEqual({
    chain: undefined,
    start: { letter: undefined, number: 82, insertion: 'A' },
    end: { letter: undefined, number: 82, insertion: 'A' },
  })
  expect(parseResidueQuery('H: Y100A-101')).toEqual({
    chain: 'H',
    start: { letter: 'Y', number: 100, insertion: 'A' },
    end: { letter: undefined, number: 101 },
  })
  expect(parseResidueQuery('1A:248')).toMatchObject({ chain: '1A' })
})

test('a residue with an insertion code selects that residue alone', () => {
  const target = (text: string) => {
    const checked = checkResidueQuery(text, HEAVY)
    return 'problem' in checked
      ? checked.problem
      : residueQueryTarget(checked.query, HEAVY)
  }
  expect(target('100A')).toEqual({ positions: [{ start: 2, end: 3 }] })
  expect(target('C100A')).toEqual({ positions: [{ start: 2, end: 3 }] })
  expect(target('100A-101')).toEqual({ positions: [{ start: 2, end: 5 }] })
  // a plain number keeps the saved-session form, and means 100 alone
  expect(target('100')).toEqual({ residues: { start: 100, end: 100 } })
})

test('a query orders inserted residues after their number', () => {
  const runs = (text: string) => {
    const checked = checkResidueQuery(text, HEAVY)
    return 'problem' in checked ? [] : queryPositions(checked.query, HEAVY)
  }
  expect(runs('100')).toEqual([{ start: 1, end: 2 }])
  expect(runs('100-101')).toEqual([{ start: 1, end: 5 }])
  expect(runs('99-100A')).toEqual([{ start: 0, end: 3 }])
})

test('names what is wrong with an insertion-coded residue', () => {
  expect(heavyProblem('100C')).toBe(
    'No residue numbered 100C in this structure',
  )
  expect(heavyProblem('W100A')).toBe('Residue 100A is C100A, not W100A')
  expect(heavyProblem('100B-100A')).toBe('100B-100A ends before it starts')
  expect(problemOf('82A')).toBe('No residue numbered 82A in this structure')
})

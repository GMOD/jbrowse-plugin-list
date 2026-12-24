import { hollowLabel, missedNote, unreadError } from './hollowWalks'

import type { AbridgedCut } from './hollowWalks'

const cutOf = (
  haplotype: string,
  name: string,
  status: 'tooLarge' | 'failed',
  requested: string[] = [],
) =>
  ({
    walks: [
      {
        name,
        haplotype,
        bp: 900,
        fragmentBp: 900,
        status,
        ...(status === 'failed' ? { error: 'network down' } : {}),
        ...(requested.length > 0 ? { requestedAs: requested[0] } : {}),
      },
    ],
    haplotypes: 2,
    requested,
    unmatched: [],
  }) as unknown as AbridgedCut

test('a hollow walk goes by its haplotype, or by its sample where its path states none', () => {
  expect(hollowLabel('HG002#1#chr6')).toBe('HG002#1')
  expect(hollowLabel('grape#chr1')).toBe('grape')
  expect(hollowLabel('chr1')).toBe('chr1')
})

test('why a walk could not be read is found by its path name, with a haplotype field or without', () => {
  expect(
    unreadError(cutOf('HG002#1', 'HG002#1#chr6', 'failed'), 'HG002#1#chr6'),
  ).toBe('network down')
  expect(
    unreadError(cutOf('grape', 'grape#chr1', 'failed'), 'grape#chr1'),
  ).toBe('network down')
})

test('a haplotype asked for and missed is named as it was asked for', () => {
  expect(
    missedNote(
      cutOf('HG002#1', 'HG002#1#chr6', 'tooLarge', ['HG002#1']),
      'plugin',
    ),
  ).toMatch(/^HG002#1 is too large/)
})

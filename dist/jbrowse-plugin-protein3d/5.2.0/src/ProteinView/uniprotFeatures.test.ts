import { readFileSync } from 'node:fs'
import path from 'node:path'

import { expect, test } from 'vitest'

import { parseUniProtGff, uniProtFeatureRecords } from './uniprotFeatures'
import { reduceRecords } from './variantEffects'

const row = (note: string) =>
  ['P04637', 'UniProtKB', 'Domain', '102', '292', '.', '.', '.', note].join(
    '\t',
  )

test('a note decodes its escapes', () => {
  expect(parseUniProtGff(row('Note=DNA%2Dbinding'))[0]?.description).toBe(
    'DNA-binding',
  )
})

test('a malformed escape keeps its raw text rather than failing the track', () => {
  const features = parseUniProtGff(
    `${row('Note=50%25 then 7%')}\n${row('Note=intact')}`,
  )
  expect(features.map(f => f.description)).toEqual(['50%25 then 7%', 'intact'])
})

// human lysozyme's entry as rest.uniprot.org served it, 2026-12
const LYSOZYME = parseUniProtGff(
  readFileSync(
    path.join(import.meta.dirname, '../test_data/P61626.gff'),
    'utf8',
  ),
)

test('a feature is a record on every residue it covers, a bond on its two ends alone', () => {
  const { records, positions } = uniProtFeatureRecords(LYSOZYME)
  const typesAt = (position: number) =>
    records.filter(r => r.position === position).map(r => r.fields.type)
  expect(typesAt(53)).toEqual(['Chain', 'Domain', 'Active site', 'Helix'])
  // Cys24-Cys146 is a bond, and the residues between take no record of it
  expect(typesAt(24)).toEqual(['Chain', 'Domain', 'Disulfide bond', 'Helix'])
  expect(typesAt(25)).not.toContain('Disulfide bond')
  expect(records.filter(r => r.fields.type === 'Natural variant')).toEqual([
    {
      position: 74,
      fields: { type: 'Natural variant', description: 'In AMYLD5. I->T' },
    },
    {
      position: 85,
      fields: { type: 'Natural variant', description: 'In AMYLD5. D->H' },
    },
    { position: 88, fields: { type: 'Natural variant', description: 'T->N' } },
  ])
  // the Chain reaches the entry's last residue, 148
  expect(positions).toHaveLength(148)
})

test('a count of the natural variants reads 0 on every other residue of the entry', () => {
  const counts = reduceRecords(
    uniProtFeatureRecords(LYSOZYME),
    { op: 'count', as: 'n' },
    [{ field: 'type', equal: 'Natural variant' }],
  )
  expect(counts.size).toBe(148)
  expect([...counts].filter(([, n]) => n > 0)).toEqual([
    [74, 1],
    [85, 1],
    [88, 1],
  ])
})

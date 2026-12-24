import { expect, test } from 'vitest'

import {
  caOnlyMmcif,
  parseMmcif,
  parseStructure,
} from '../test_data/molstarStructure'
import { POCKET_MMCIF } from '../test_data/pocketStructure'
import { residueSites } from './residueSites'

test('names every residue by its author chain and number, copies of a chain apart', async () => {
  const structure = await parseStructure([
    { asym: 'A', entity: '1', residues: ['MET', 'LYS'], authFrom: 94 },
    { asym: 'B', entity: '1', residues: ['MET', 'LYS'], authFrom: 501 },
  ])
  expect([...residueSites([structure])]).toEqual([
    ['A:94', true],
    ['A:95', true],
    ['B:501', true],
    ['B:502', true],
  ])
})

test('tells two residues of one number apart by insertion code', async () => {
  const plain = caOnlyMmcif([
    { asym: 'H', entity: '1', residues: ['MET', 'LYS', 'ALA'], authFrom: 52 },
  ])
  // 52, 52A, 53
  const text = plain
    .replace(
      '_atom_site.auth_seq_id\n',
      '_atom_site.auth_seq_id\n_atom_site.pdbx_PDB_ins_code\n',
    )
    .replace(' 52 H 1', ' 52 ? H 1')
    .replace(' 53 H 1', ' 52 A H 1')
    .replace(' 54 H 1', ' 53 ? H 1')
  expect([...residueSites([await parseMmcif(text)]).keys()]).toEqual([
    'H:52',
    'H:52A',
    'H:53',
  ])
})

test('says a ligand and a water are no residue of a polymer', async () => {
  const sites = residueSites([await parseMmcif(POCKET_MMCIF)])
  expect(sites.get('A:9')).toBe(true)
  expect(sites.get('A:302')).toBe(false)
  expect(sites.get('A:303')).toBe(false)
})

test('names the residues of every model of an ensemble, which need not hold the same ones', async () => {
  const first = await parseStructure([
    { asym: 'A', entity: '1', residues: ['MET', 'LYS'] },
  ])
  const second = await parseStructure([
    { asym: 'A', entity: '1', residues: ['MET', 'LYS', 'ALA'] },
    { asym: 'B', entity: '1', residues: ['MET'] },
  ])
  expect([...residueSites([first, second]).keys()]).toEqual([
    'A:1',
    'A:2',
    'A:3',
    'B:1',
  ])
  expect(residueSites([]).size).toBe(0)
})

test("a docked ligand numbered as a polymer's residue leaves the site a polymer's", async () => {
  const text = caOnlyMmcif([
    { asym: 'A', entity: '1', residues: ['MET', 'LYS'] },
    { asym: 'C', entity: '3', residues: ['MOV'] },
  ]).replace(/(MOV C 3 .*) C 1$/m, '$1 A 1')
  expect([...residueSites([await parseMmcif(text)])]).toEqual([
    ['A:1', true],
    ['A:2', true],
  ])
})

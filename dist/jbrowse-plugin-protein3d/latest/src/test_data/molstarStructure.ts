import { OrderedSet } from 'molstar/lib/mol-data/int'
import { CIF } from 'molstar/lib/mol-io/reader/cif'
import { trajectoryFromMmCIF } from 'molstar/lib/mol-model-formats/structure/mmcif'
import {
  Structure,
  StructureElement,
  StructureProperties,
} from 'molstar/lib/mol-model/structure'
import { Task } from 'molstar/lib/mol-task'

export interface TestChain {
  asym: string
  entity: string
  residues: string[]
  /** entity_poly.pdbx_seq_one_letter_code_can, which names a modified
   * residue's parent (MSE is M) */
  canonical?: string
  polyType?: string
  /** laid out as a straight strand rather than the default α-helix */
  extended?: boolean
  /** each residue's B_iso_or_equiv, a model's pLDDT; the file writes the
   * column only when a chain gives them, and `?` for a chain that does not */
  bFactors?: number[]
  /** the first residue's auth_seq_id, the rest numbered on from it; 1 by
   * default, as label_seq_id is */
  authFrom?: number
}

function entityPolyLoop(chains: TestChain[]) {
  const byEntity = new Map<string, string>()
  for (const { entity, canonical, polyType } of chains) {
    if (canonical) {
      byEntity.set(
        entity,
        `${entity} '${polyType ?? 'polypeptide(L)'}' ${canonical}`,
      )
    }
  }
  const rows = [...byEntity.values()]
  return rows.length > 0
    ? `loop_
_entity_poly.entity_id
_entity_poly.type
_entity_poly.pdbx_seq_one_letter_code_can
${rows.join('\n')}
`
    : ''
}

/** A biological assembly: the listed chains under the identity. */
export interface TestAssembly {
  id: string
  asymIds: string[]
  oligomericDetails: string
}

function assemblyLoops(assemblies: TestAssembly[]) {
  if (assemblies.length === 0) {
    return ''
  }
  const matrix = [1, 2, 3]
    .flatMap(i =>
      [1, 2, 3].map(
        j => `_pdbx_struct_oper_list.matrix[${i}][${j}] ${i === j ? 1 : 0}`,
      ),
    )
    .join('\n')
  const vector = [1, 2, 3]
    .map(i => `_pdbx_struct_oper_list.vector[${i}] 0`)
    .join('\n')
  return `loop_
_pdbx_struct_assembly.id
_pdbx_struct_assembly.details
_pdbx_struct_assembly.oligomeric_details
_pdbx_struct_assembly.oligomeric_count
${assemblies.map(a => `${a.id} author_defined_assembly ${a.oligomericDetails} ${a.asymIds.length}`).join('\n')}
loop_
_pdbx_struct_assembly_gen.assembly_id
_pdbx_struct_assembly_gen.oper_expression
_pdbx_struct_assembly_gen.asym_id_list
${assemblies.map(a => `${a.id} 1 ${a.asymIds.join(',')}`).join('\n')}
_pdbx_struct_oper_list.id 1
_pdbx_struct_oper_list.type 'identity operation'
${matrix}
${vector}
`
}

/**
 * A CA-only mmCIF, one atom per residue numbered from label_seq_id 1. Each
 * chain is an α-helix of its own, so a superposition has real geometry to fit,
 * and every model after the first is nudged, as an NMR ensemble's are.
 */
export function caOnlyMmcif(
  chains: TestChain[],
  {
    models = 1,
    assemblies = [],
  }: { models?: number; assemblies?: TestAssembly[] } = {},
) {
  const rows: string[] = []
  const withB = chains.some(c => c.bFactors)
  for (let model = 1; model <= models; model++) {
    chains.forEach(
      (
        { asym, entity, residues, extended, bFactors, authFrom = 1 },
        chainIndex,
      ) => {
        residues.forEach((comp, i) => {
          const b = withB ? ` ${bFactors?.[i] ?? '?'}` : ''
          const turn = (i * 100 * Math.PI) / 180
          const x =
            (extended ? 0 : 2.3 * Math.cos(turn)) +
            20 * chainIndex +
            0.2 * (model - 1)
          const y = extended ? (i % 2) * 1.0 : 2.3 * Math.sin(turn)
          const z = (extended ? 3.3 : 1.5) * i
          rows.push(
            `ATOM ${rows.length + 1} C CA ${comp} ${asym} ${entity} ${i + 1} ${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)} ${authFrom + i} ${asym} ${model}${b}`,
          )
        })
      },
    )
  }
  return `data_TEST
${entityPolyLoop(chains)}${assemblyLoops(assemblies)}loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.auth_seq_id
_atom_site.auth_asym_id
_atom_site.pdbx_PDB_model_num
${withB ? '_atom_site.B_iso_or_equiv\n' : ''}${rows.join('\n')}
`
}

/**
 * Every residue the given structures hold, as `auth_asym_id:auth_seq_id`,
 * each once and in order: what a component draws, read back.
 */
export function residuesOf(structures: readonly (Structure | undefined)[]) {
  const found = new Map<string, { chain: string; seq: number }>()
  for (const structure of structures) {
    for (const unit of structure?.units ?? []) {
      const location = StructureElement.Location.create(structure, unit)
      OrderedSet.forEach(unit.elements, element => {
        location.element = element
        const chain = StructureProperties.chain.auth_asym_id(location)
        const seq = StructureProperties.residue.auth_seq_id(location)
        found.set(`${chain}:${seq}`, { chain, seq })
      })
    }
  }
  return [...found.values()]
    .sort((a, b) => a.chain.localeCompare(b.chain) || a.seq - b.seq)
    .map(({ chain, seq }) => `${chain}:${seq}`)
}

/**
 * A Mol* Structure parsed from `caOnlyMmcif`, without a plugin. Every call
 * parses anew, so two calls give two models with different ids, as two loads
 * into one view do.
 */
export async function parseStructure(chains: TestChain[]) {
  return parseMmcif(caOnlyMmcif(chains))
}

/** A Mol* Structure parsed from mmCIF text, without a plugin. */
export async function parseMmcif(text: string) {
  const parsed = await CIF.parseText(text).run()
  if (parsed.isError) {
    throw new Error(parsed.message)
  }
  const trajectory = await trajectoryFromMmCIF(parsed.result.blocks[0]!).run()
  return Structure.ofModel(
    await Task.resolveInContext(trajectory.getFrameAtIndex(0)),
  )
}

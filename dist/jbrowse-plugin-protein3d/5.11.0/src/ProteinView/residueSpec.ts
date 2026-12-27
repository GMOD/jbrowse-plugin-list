import type { MolScriptBuilder } from 'molstar/lib/mol-script/language/builder'
import type { Expression } from 'molstar/lib/mol-script/language/expression'

export interface ResidueSite {
  kind: 'residue'
  chain: string
  seq: number
  insertion: string
  atom?: string
}

export interface ComponentSite {
  kind: 'component'
  compId: string
}

export interface ChainSite {
  kind: 'chain'
  chain: string
}

export type Site = ResidueSite | ComponentSite | ChainSite

const RESIDUE = /^([^:@\s]+):(-?\d+)([A-Za-z]?)(?:@([A-Za-z0-9'"*]+))?$/
const COMPONENT = /^[A-Za-z0-9]{1,5}$/
const CHAIN = /^([^:@\s]+):\*$/

/**
 * `<auth_asym_id>:<auth_seq_id>`, an insertion code after the number
 * (`A:52B`) and an atom after `@` (`A:248@NH2`): the numbering a paper cites.
 */
function parseResidue(text: string): ResidueSite | undefined {
  const match = RESIDUE.exec(text.trim())
  return match
    ? {
        kind: 'residue',
        chain: match[1]!,
        seq: Number(match[2]),
        insertion: match[3]!,
        atom: match[4],
      }
    : undefined
}

/**
 * A residue as above, a bare component id (`MOV`, `HEM`) naming every residue
 * of that component, or a whole chain (`G:*`).
 */
export function parseSite(text: string): Site | undefined {
  const residue = parseResidue(text)
  const trimmed = text.trim()
  const chain = CHAIN.exec(trimmed)
  return (
    residue ??
    (chain
      ? { kind: 'chain', chain: chain[1]! }
      : COMPONENT.test(trimmed)
        ? { kind: 'component', compId: trimmed.toUpperCase() }
        : undefined)
  )
}

/** A residue's site in its one spelling, whose text two sites share exactly
 * when they name the same residue: what values keyed by site are read by. */
export function residueSiteKey(chain: string, seq: number, insertion: string) {
  return `${chain}:${seq}${insertion}`
}

/** `text` as a residue's site key; undefined for an atom of one, a component,
 * a whole chain, or no site. */
export function siteKeyOf(text: string) {
  const site = parseResidue(text)
  return site && site.atom === undefined
    ? residueSiteKey(site.chain, site.seq, site.insertion)
    : undefined
}

type Builder = typeof MolScriptBuilder

/** The atoms `site` names, whole residues unless the site names an atom. */
export function siteExpression(MS: Builder, site: Site): Expression {
  if (site.kind === 'component') {
    return MS.struct.generator.atomGroups({
      'residue-test': MS.core.rel.eq([MS.ammp('auth_comp_id'), site.compId]),
      'group-by': MS.struct.atomProperty.macromolecular.residueKey(),
    })
  }
  if (site.kind === 'chain') {
    return MS.struct.generator.atomGroups({
      'chain-test': MS.core.rel.eq([MS.ammp('auth_asym_id'), site.chain]),
    })
  }
  return MS.struct.generator.atomGroups({
    'chain-test': MS.core.rel.eq([MS.ammp('auth_asym_id'), site.chain]),
    'residue-test': MS.core.logic.and([
      MS.core.rel.eq([MS.ammp('auth_seq_id'), site.seq]),
      MS.core.rel.eq([MS.ammp('pdbx_PDB_ins_code'), site.insertion]),
    ]),
    ...(site.atom
      ? {
          'atom-test': MS.core.rel.eq([MS.ammp('label_atom_id'), site.atom]),
        }
      : {}),
    'group-by': MS.struct.atomProperty.macromolecular.residueKey(),
  })
}
